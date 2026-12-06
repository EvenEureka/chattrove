import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { importText } from "../src/core/importer.ts";
import { searchSessions } from "../src/cli/search.ts";
import { serve } from "../src/cli/serve.ts";
import { emptySummary, sessions } from "../src/cli/sessions.ts";

const claudeLine = (sessionId: string, role: "user" | "assistant", text: string, t: string) =>
  JSON.stringify({ type: role, sessionId, cwd: "/work/demo", timestamp: t, message: { role, content: text } });

async function fixture(): Promise<{ dir: string; claudeDir: string; cache: string }> {
  const dir = await mkdtemp(join(tmpdir(), "chattrove-cli-"));
  const claudeDir = join(dir, "claude");
  await mkdir(join(claudeDir, "p"), { recursive: true });
  await writeFile(
    join(claudeDir, "p", "s1.jsonl"),
    [claudeLine("s1", "user", "why does qsub leave my job in Eqw", "2026-11-01T10:00:00Z"), claudeLine("s1", "assistant", "run kinit and aklog first", "2026-11-01T10:00:05Z")].join("\n"),
  );
  await writeFile(
    join(claudeDir, "p", "s2.jsonl"),
    [claudeLine("s2", "user", "explain the Kalman gain", "2026-11-02T10:00:00Z"), claudeLine("s2", "assistant", "it weighs the sensor against the model", "2026-11-02T10:00:05Z")].join("\n"),
  );
  return { dir, claudeDir, cache: join(dir, "cache", "sessions.ndjson") };
}

test("sessions are parsed once and then come from the cache until their file changes", async () => {
  const { dir, claudeDir, cache } = await fixture();
  try {
    const run = async () => {
      const summary = emptySummary();
      const ids: string[] = [];
      for await (const { conv } of sessions({ claudeDir, cache }, summary)) ids.push(conv.nativeId);
      return { summary, ids };
    };
    const first = await run();
    assert.deepEqual(first.ids, ["s1", "s2"]);
    assert.equal(first.summary.parsed, 2);
    const second = await run();
    assert.deepEqual(second.ids, ["s1", "s2"]);
    assert.equal(second.summary.parsed, 0);

    const f = join(claudeDir, "p", "s2.jsonl");
    await writeFile(f, (await readFile(f, "utf8")) + "\n" + claudeLine("s2", "user", "and the covariance update?", "2026-11-02T10:05:00Z"));
    const third = await run();
    assert.equal(third.summary.parsed, 1);
    assert.equal(third.summary.messages, 5);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("search finds a session from the terminal and says how to resume it", async () => {
  const { dir, claudeDir, cache } = await fixture();
  try {
    const hits = await searchSessions("aklog", { claudeDir, cache });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].resume, "claude --resume s1");
    assert.match(hits[0].snippet ?? "", /aklog/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("serve hands over sessions only with the token, and only what changed since", async () => {
  const { dir, claudeDir, cache } = await fixture();
  const old = new Date("2026-11-01T00:00:00Z");
  await utimes(join(claudeDir, "p", "s1.jsonl"), old, old);
  const server = await serve({ port: 0, token: "test-token-for-this-test-only", claudeDir, cache });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    assert.equal((await fetch(`${base}/sessions`)).status, 401);
    assert.equal((await fetch(`${base}/sessions`, { headers: { Authorization: "Bearer wrong" } })).status, 401);
    const auth = { headers: { Authorization: "Bearer test-token-for-this-test-only" } };
    const all = importText("x", await (await fetch(`${base}/sessions`, auth)).text());
    assert.equal(all.kind, "bundle");
    assert.deepEqual(all.conversations.map((c) => c.nativeId).sort(), ["s1", "s2"]);
    const since = new Date("2026-11-01T12:00:00Z").getTime();
    const recent = importText("x", await (await fetch(`${base}/sessions?since=${since}`, auth)).text());
    assert.deepEqual(recent.conversations.map((c) => c.nativeId), ["s2"]);
    // A request that names another host is refused even with the token (DNS rebinding).
    const res = await new Promise<number>((resolve, reject) => {
      import("node:http").then(({ request }) => {
        const r = request(`${base}/sessions`, { headers: { Host: "evil.example", Authorization: "Bearer test-token-for-this-test-only" } }, (x) => resolve(x.statusCode ?? 0));
        r.on("error", reject);
        r.end();
      });
    });
    assert.equal(res, 403);
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
