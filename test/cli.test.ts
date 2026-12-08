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
    assert.deepEqual(tools.map((x: any) => x.name), ["search_conversations", "get_conversation", "get_handoff", "list_recent_conversations"]);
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

// ---------- continue / hand-off ----------
import { latest, noteFor, pick } from "../src/cli/continue.ts";
import { handoffMark } from "../src/core/handoff.ts";
import { callTool as tool } from "../src/cli/mcp.ts";
import type { Conversation as Conv } from "../src/core/types.ts";

const mk = (source: Conv["source"], id: string, title: string, texts: string[], at: number, project?: string): Conv => ({
  id: `${source}:${id}`, source, nativeId: id, title, createdAt: at, updatedAt: at, ...(project ? { project } : {}),
  messages: texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text })),
});

test("continue picks a conversation by id, by the start of an id, or by words; --last prefers this directory and the other tool", async () => {
  const all = [
    mk("claude-code", "aaaa1111-2222", "Port the parser", ["port the parser to rust", "started on lexer.rs"], 300, "/work/parser"),
    mk("codex", "bbbb3333-4444", "Retry logic", ["review the retry logic", "the backoff never resets"], 400, "/work/client"),
    mk("claude-code", "cccc5555-6666", "Docs pass", ["tidy the docs", "done"], 500, "/work/other"),
    mk("chatgpt", "g1", "Kalman intuition", ["explain the kalman gain", "a trust dial"], 600),
  ];
  assert.equal(pick(all, "codex:bbbb3333-4444")?.title, "Retry logic");
  assert.equal(pick(all, "aaaa1111")?.title, "Port the parser");
  assert.equal(pick(all, "kalman gain")?.title, "Kalman intuition");
  assert.equal(pick(all, "zzzz nothing"), null);
  assert.equal(latest(all, "/work/parser")?.title, "Port the parser");
  assert.equal(latest(all, "/nowhere")?.title, "Docs pass");
  // Taking over in Codex: its own sessions are not what is being continued.
  assert.equal(latest(all, "/work/client", "codex")?.title, "Docs pass");
  assert.equal(latest([all[3]], "/x"), null);

  const note = noteFor(all, all[0]);
  assert.ok(note.includes(handoffMark("claude-code:aaaa1111-2222")));
  assert.ok(note.includes("It was work in: /work/parser"));
  assert.ok(note.includes("get_conversation with id claude-code:aaaa1111-2222"));

  // A session started from that note is linked back, and its own note names where it came from.
  const next = mk("codex", "dddd7777", "Port the parser, continued", [note + "carry on with the parser", "ok"], 700, "/work/parser");
  const third = mk("claude-code", "eeee8888", "Parser, third leg", [noteFor([...all, next], next) + "finish the tests", "ok"], 800, "/work/parser");
  const n3 = noteFor([...all, next, third], third);
  // The whole chain comes along, oldest first, each with what was first asked there.
  assert.equal(n3.split("This is the hand-off note.").length, 2, "the earlier notes are not quoted inside this one");
  assert.ok(n3.includes("[a hand-off note from an earlier conversation stood here; see above]\nfinish the tests"));
  assert.ok(n3.includes("## Before this conversation (earlier ones it continued, oldest first)\n\n- Port the parser: port the parser to rust\n- Port the parser, continued: carry on with the parser"), n3.slice(0, 600));

  const viaTool = await tool("get_handoff", { conversation: "retry logic" }, async () => [...all, next]);
  assert.ok(!viaTool.isError);
  assert.ok(viaTool.text.includes("(ChatTrove · continues codex:bbbb3333-4444)"));
  assert.ok(viaTool.text.includes("Me: review the retry logic"));
  const listed = await tool("list_recent_conversations", { limit: 1 }, async () => [...all, next]);
  assert.ok(listed.text.includes("continues: claude-code:aaaa1111-2222"));
  assert.ok((await tool("get_handoff", { conversation: "qqqq" }, async () => all)).isError);
});

test("chattrove brief as a start hook answers in the hook's shape, and stays silent when there is nothing or the session is not starting", async () => {
  const { spawn } = await import("node:child_process");
  const { dir, claudeDir } = await fixture();
  const run = (input: string, extra: string[] = []) =>
    new Promise<{ out: string; code: number | null }>((resolve) => {
      const child = spawn(process.execPath, ["src/cli/chattrove.ts", "brief", "--hook", "codex", "--claude-dir", claudeDir, "--no-codex", "--no-library", "--no-cache", "--days", "100000", ...extra]);
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.on("exit", (code) => resolve({ out, code }));
      child.stdin.end(input);
    });
  try {
    const started = await run(JSON.stringify({ cwd: "/work/demo", session_id: "new", source: "startup" }));
    assert.equal(started.code, 0);
    const answer = JSON.parse(started.out);
    assert.equal(answer.hookSpecificOutput.hookEventName, "SessionStart");
    const text: string = answer.hookSpecificOutput.additionalContext;
    assert.ok(text.startsWith("[ChatTrove briefing]"));
    assert.ok(text.includes("(id claude-code:s2)") && text.includes("it ended with: it weighs the sensor against the model"), text);
    // Elsewhere, after a compaction, or with input that is not JSON: no output, and never a failure.
    assert.deepEqual(await run(JSON.stringify({ cwd: "/work/elsewhere", source: "startup" })), { out: "", code: 0 });
    assert.deepEqual(await run(JSON.stringify({ cwd: "/work/demo", source: "compact" })), { out: "", code: 0 });
    assert.deepEqual(await run("not json", ["--dir", "/work/nowhere"]), { out: "", code: 0 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
