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

test("MCP: an AI tool can search every assistant's conversations and read one", async () => {
  const { handle } = await import("../src/cli/mcp.ts");
  const { mergeIntoLibrary, everything } = await import("../src/cli/library.ts");
  const { dir, claudeDir, cache } = await fixture();
  const library = join(dir, "data", "library.ndjson");
  try {
    await mergeIntoLibrary(library, [
      { id: "deepseek:d1", source: "deepseek", nativeId: "d1", title: "卡尔曼滤波推导", createdAt: 1790000000000, updatedAt: 1790000000000, url: "https://chat.deepseek.com/a/chat/s/d1", messages: [{ role: "user", text: "推导 Kalman gain 的公式" }, { role: "assistant", text: "对增益求导并令其为零。" }] },
    ]);
    const load = () => everything({ claudeDir, cache, library });
    const rpc = (id: number, method: string, params?: unknown) => handle({ jsonrpc: "2.0", id, method, params }, load, "9.9.9") as Promise<any>;

    const init = await rpc(1, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } });
    assert.equal(init.result.protocolVersion, "2025-03-26");
    assert.deepEqual(init.result.capabilities, { tools: {} });
    assert.equal(init.result.serverInfo.name, "chattrove");
    assert.equal(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }, load, "9.9.9"), null);

    const tools = (await rpc(2, "tools/list")).result.tools;
    assert.deepEqual(tools.map((x: any) => x.name), ["search_conversations", "get_conversation", "list_recent_conversations"]);
    for (const tool of tools) assert.equal(tool.inputSchema.type, "object");

    // A web chat shared by the extension and a local coding session are searched together.
    const web = (await rpc(3, "tools/call", { name: "search_conversations", arguments: { query: "kalman gain" } })).result;
    assert.equal(web.isError, false);
    assert.match(web.content[0].text, /\[DeepSeek\] 卡尔曼滤波推导/);
    assert.match(web.content[0].text, /id: deepseek:d1/);
    assert.match(web.content[0].text, /open: https:\/\/chat\.deepseek\.com/);
    const local = (await rpc(4, "tools/call", { name: "search_conversations", arguments: { query: "aklog" } })).result.content[0].text;
    assert.match(local, /id: claude-code:s1/);
    assert.match(local, /resume: claude --resume s1/);

    const full = (await rpc(5, "tools/call", { name: "get_conversation", arguments: { id: "claude-code:s1" } })).result.content[0].text;
    assert.match(full, /User: why does qsub leave my job in Eqw/);
    assert.match(full, /Claude Code: run kinit and aklog first/);

    const recent = (await rpc(6, "tools/call", { name: "list_recent_conversations", arguments: { limit: 2 } })).result.content[0].text;
    assert.equal(recent.split("\n\n").length, 2);

    assert.equal((await rpc(7, "tools/call", { name: "get_conversation", arguments: { id: "nope:1" } })).result.isError, true);
    assert.equal((await rpc(8, "no/such/method")).error.code, -32601);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("serve stores web conversations the extension shares, and refuses them when sharing is off", async () => {
  const { readLibrary } = await import("../src/cli/library.ts");
  const { dir, claudeDir, cache } = await fixture();
  const library = join(dir, "data", "library.ndjson");
  const token = "test-token-for-this-test-only";
  const body = [JSON.stringify({ format: "chattrove-bundle", version: 1 }), JSON.stringify({ id: "kimi:k1", source: "kimi", nativeId: "k1", title: "t", createdAt: 1, updatedAt: 2, messages: [{ role: "user", text: "hello" }] })].join("\n");
  const on = await serve({ port: 0, token, claudeDir, cache, library });
  const off = await serve({ port: 0, token, claudeDir, cache });
  const url = (s: typeof on) => `http://127.0.0.1:${(s.address() as AddressInfo).port}/library`;
  try {
    assert.equal((await fetch(url(on), { method: "POST", body })).status, 401);
    const ok = await fetch(url(on), { method: "POST", body, headers: { Authorization: `Bearer ${token}` } });
    assert.deepEqual(await ok.json(), { saved: 1, total: 1 });
    await fetch(url(on), { method: "POST", body, headers: { Authorization: `Bearer ${token}` } });
    assert.deepEqual((await readLibrary(library)).map((c) => c.id), ["kimi:k1"]);
    assert.equal((await fetch(url(off), { method: "POST", body, headers: { Authorization: `Bearer ${token}` } })).status, 403);
  } finally {
    on.close();
    off.close();
    await rm(dir, { recursive: true, force: true });
  }
});
