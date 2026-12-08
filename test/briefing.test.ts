import assert from "node:assert/strict";
import { test } from "node:test";
import { projectBriefing, projectTerms, relatedChats, sameProject } from "../src/core/briefing.ts";
import { handoffBrief } from "../src/core/handoff.ts";
import type { Conversation, Source } from "../src/core/types.ts";

const NOW = Date.UTC(2026, 11, 7);
const DAY = 86_400_000;
const mk = (source: Source, id: string, title: string, texts: string[], ageDays: number, extra: Partial<Conversation> = {}): Conversation => ({
  id: `${source}:${id}`, source, nativeId: id, title, createdAt: NOW - ageDays * DAY, updatedAt: NOW - ageDays * DAY,
  messages: texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text })), ...extra,
});

const cc = mk("claude-code", "a1", "Rate limiter for the API", ["Add a rate limiter to limiter.js, sliding window.", "A sliding-window log per key is the simplest correct choice here. I will write allow(key) that way.", "Keep it in memory, no Redis.", "In memory it is: a Map from key to an array of timestamps, pruned on every call."], 2, { project: "/work/ratelimit-api" });
const cx = mk("codex", "b2", "↪ Rate limiter for the API", [handoffBrief(cc, {}) + "write the pruning and the test", "Done. allow(key) now drops timestamps older than 60 s, and the test checks that request 101 is refused."], 1, { project: "/work/ratelimit-api" });
const other = mk("codex", "c3", "Docs pass", ["tidy the docs", "done, three files changed and nothing else touched"], 1, { project: "/work/other" });
const web = mk("chatgpt", "w1", "Sliding window or token bucket for a rate limiter?", ["Which is better for an API rate limiter?", "A sliding window is exact; a token bucket allows bursts."], 5, { url: "https://chatgpt.com/c/w1" });
const noise = mk("gemini", "w2", "Weekend in Chicago", ["Plan a trip", "Day one: the Art Institute."], 3);
const all = [cc, cx, other, web, noise];

test("the briefing lists the sessions held in this directory, newest first, with where each stopped", () => {
  const b = projectBriefing(all, { dir: "/work/ratelimit-api", now: NOW });
  assert.ok(b.startsWith("[ChatTrove briefing]"));
  const iCx = b.indexOf("- Codex · 2026-12-06 · ↪ Rate limiter for the API (id codex:b2)");
  const iCc = b.indexOf("- Claude Code · 2026-12-05 · Rate limiter for the API (id claude-code:a1)");
  assert.ok(iCx > 0 && iCc > iCx, b);
  // The hand-off note a session opened with is not what was "last asked" there.
  assert.ok(b.includes("  last asked: write the pruning and the test\n  it ended with: Done. allow(key) now drops timestamps older than 60 s"), b);
  assert.ok(b.includes("  last asked: Keep it in memory, no Redis.\n  it ended with: In memory it is: a Map from key to an array of timestamps, pruned on every call."));
  assert.ok(!b.includes("Docs pass"), "a session in another directory stays out");
  assert.ok(b.length < 2700);
});

test("web chats come in only when they share the project's words; unrelated ones stay out", () => {
  const b = projectBriefing(all, { dir: "/work/ratelimit-api", now: NOW });
  assert.ok(b.includes("## Chats elsewhere that look related (matched by words, not checked)\n- ChatGPT · 2026-12-02 · Sliding window or token bucket for a rate limiter? (id chatgpt:w1; shares: "), b);
  assert.ok(!b.includes("Chicago"));
  assert.ok(!projectBriefing(all, { dir: "/work/ratelimit-api", now: NOW, web: 0 }).includes("Chats elsewhere"));
  // A chat filed in a ChatGPT project named like the directory is related by that alone.
  const filed = mk("chatgpt", "w3", "Naming things", ["what to call it", "call it gate"], 4, { project: "Ratelimit-API" });
  assert.equal(relatedChats([filed], "/work/ratelimit-api", [], NOW, 3).length, 1);
  // One common word in a title is not enough.
  const weak = mk("claude", "w4", "API design notes", ["notes", "ok"], 4);
  assert.equal(relatedChats([weak], "/work/ratelimit-api", [cc], NOW, 3).length, 0);
  assert.deepEqual(projectTerms("/work/src", []).terms, [], "a generic directory name gives no words");
});

test("nothing to tell gives an empty briefing; the starting session and old sessions are left out", () => {
  assert.equal(projectBriefing(all, { dir: "/work/empty", now: NOW }), "");
  assert.equal(projectBriefing([other], { dir: "/work/other", now: NOW, exclude: "codex:c3" }), "");
  const old = mk("claude-code", "o1", "Ancient", ["q", "an answer that is long enough to count"], 45, { project: "/work/x-y-z" });
  assert.equal(projectBriefing([old], { dir: "/work/x-y-z", now: NOW }), "");
  const open = mk("claude-code", "p1", "Half done", ["start the migration"], 1, { project: "/work/x-y-z" });
  assert.ok(projectBriefing([open], { dir: "/work/x-y-z", now: NOW }).includes("  last asked: start the migration\n  that got no answer\n"));
  const paused = mk("claude-code", "p2", "Paused", ["start the migration", "Tables one to three are migrated; four is next.", "stop here"], 1, { project: "/work/x-y-z" });
  assert.ok(projectBriefing([paused], { dir: "/work/x-y-z", now: NOW }).includes("  last asked: stop here\n  that got no answer; the answer before it: Tables one to three are migrated; four is next."));
});

test("a sub-directory counts as the same project, the home directory does not", () => {
  assert.ok(sameProject("/work/ratelimit-api", "/work/ratelimit-api/"));
  assert.ok(sameProject("/home/me/code/api", "/home/me/code/api/src"));
  assert.ok(sameProject("/home/me/code/api/src", "/home/me/code/api"));
  assert.ok(!sameProject("/home/me", "/home/me/code/api"));
  assert.ok(!sameProject("/home/me/code/api", "/home/me/code/api2"));
  assert.ok(!sameProject(undefined, "/x"));
});

test("the start hook goes in and out of a settings file without touching the rest", async () => {
  const { installed, withHook, withoutHook } = await import("../src/cli/hooks.ts");
  const mine = { model: "x", hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "lint" }] }], SessionStart: [{ hooks: [{ type: "command", command: "echo hi" }] }] } };
  const a = withHook(mine, "claude", "node /p/chattrove.mjs brief --hook claude");
  assert.equal(a.model, "x");
  assert.deepEqual(a.hooks!.PreToolUse, mine.hooks.PreToolUse);
  assert.equal(a.hooks!.SessionStart.length, 2);
  assert.deepEqual(a.hooks!.SessionStart[1], { matcher: "startup", hooks: [{ type: "command", command: "node /p/chattrove.mjs brief --hook claude", timeout: 20 }] });
  assert.equal(installed(a), "node /p/chattrove.mjs brief --hook claude");
  // Installing again from another path replaces the entry, it does not add a second.
  const b = withHook(a, "claude", "node /q/chattrove.mjs brief --hook claude --web 0");
  assert.equal(b.hooks!.SessionStart.length, 2);
  assert.equal(installed(b), "node /q/chattrove.mjs brief --hook claude --web 0");
  assert.deepEqual(withoutHook(b), mine);
  assert.deepEqual(withoutHook(withHook({}, "codex", "c brief --hook codex")), {});
  assert.equal((withHook({}, "codex", "c brief --hook codex").hooks!.SessionStart[0].hooks![0] as { statusMessage?: string }).statusMessage, "ChatTrove: earlier work on this project");
  assert.equal(installed(mine), undefined);
});
