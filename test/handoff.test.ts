import assert from "node:assert/strict";
import { test } from "node:test";
import { handoffPrompt } from "../src/core/handoff.ts";
import type { Conversation } from "../src/core/types.ts";

const conv = (texts: string[], title = "Retry logic"): Conversation => ({
  id: "codex:x",
  source: "codex",
  nativeId: "x",
  title,
  createdAt: 1,
  updatedAt: 1,
  messages: texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text })),
});

test("a short conversation is handed over whole, in order, ending where the user types", () => {
  const p = handoffPrompt(conv(["Why does the backoff grow?", "It never resets.", "How do I fix it?", "Reset on success."]));
  assert.match(p, /earlier with Codex \(title: Retry logic\)/);
  const order = ["Me: Why does the backoff grow?", "Codex: It never resets.", "Me: How do I fix it?", "Codex: Reset on success."].map((s) => p.indexOf(s));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])));
  assert.ok(!p.includes("left out"));
  assert.ok(p.endsWith("My next message: "));
});

test("a long conversation keeps the opening question and the latest messages, and says what was dropped", () => {
  const texts = Array.from({ length: 40 }, (_, i) => `message number ${i} ` + "x".repeat(500));
  const p = handoffPrompt(conv(texts), { maxChars: 4000 });
  assert.ok(p.length <= 4000);
  assert.ok(p.includes("message number 0 "));
  assert.ok(p.includes("message number 39 "));
  assert.ok(!p.includes("message number 5 "));
  const m = p.match(/\[…(\d+) messages in between left out…\]/);
  assert.ok(m);
  // Dropped + kept = everything: the count in the note is exact.
  const keptCount = (p.match(/message number \d+ /g) ?? []).length;
  assert.equal(Number(m[1]) + keptCount, 40);
});

test("one oversized message is cut, not allowed to push everything else out", () => {
  const p = handoffPrompt(conv(["short question", "y".repeat(50_000), "follow-up"]), { maxMessageChars: 1000 });
  assert.ok(p.includes("[…message cut short…]"));
  assert.ok(p.includes("Me: follow-up"));
});

test("a conversation in Chinese gets Chinese framing", () => {
  const p = handoffPrompt(conv(["为什么作业一直排队？", "因为没有凭证。"], "排队问题"));
  assert.match(p, /下面是我之前和 Codex 的一段对话（标题：排队问题）/);
  assert.ok(p.includes("我: 为什么作业一直排队？"));
  assert.ok(p.endsWith("我接下来的问题： "));
});

// ---------- hand-off note ----------
import { chains, continuedFrom, handoffBrief, handoffMark } from "../src/core/handoff.ts";

test("a short conversation is handed on whole, with the mark and a request to restate", () => {
  const b = handoffBrief(conv(["Why does the backoff grow?", "It never resets."]));
  assert.ok(b.includes("(ChatTrove · continues codex:x)"));
  assert.ok(b.includes("## The whole conversation\n\n<conversation>\nMe: Why does the backoff grow?\n\nCodex: It never resets.\n</conversation>"));
  assert.ok(b.includes("(It stopped on Codex's answer.)"));
  assert.ok(b.includes("restate in two or three sentences"));
  assert.ok(b.endsWith("My next message: "));
});

test("a long conversation becomes: the first request, later requests one line each, the last exchanges word for word", () => {
  const texts: string[] = [];
  for (let i = 0; i < 30; i++) texts.push(`request ${i}: please do step ${i}\nwith details ` + "d".repeat(300), `answer ${i} ` + "a".repeat(900));
  texts.push("final question without an answer");
  const b = handoffBrief(conv(texts), { maxChars: 8000, tools: true });
  assert.ok(b.length <= 8000, String(b.length));
  assert.ok(b.includes("## What I asked for at the start\n\nrequest 0: please do step 0"));
  assert.ok(b.includes("## What I asked for along the way, and how each reply opened, in order"));
  assert.match(b, /\n- request \d+: please do step \d+ with details d+…\n  → answer \d+ a+…\n/);
  assert.match(b, /\(\d+ earlier ones not listed\)/);
  assert.match(b, /## Where it stopped \(the last \d+ messages, word for word\)/);
  assert.ok(b.includes("Me: final question without an answer"));
  assert.ok(b.includes("(The last message was mine and has no answer yet.)"));
  assert.ok(b.includes("get_conversation with id codex:x"));
  // A request listed in one line is not also repeated in the word-for-word part.
  const tailAt = b.indexOf("## Where it stopped");
  const listed = [...b.slice(0, tailAt).matchAll(/\n- request (\d+):/g)].map((m) => Number(m[1]));
  for (const n of listed) assert.ok(!b.slice(tailAt).includes(`Me: request ${n}:`), `request ${n} appears twice`);
});

test("background mode adds to a chat under way: no restating, no 'my next message'", () => {
  const b = handoffBrief(conv(["为什么作业一直排队？", "因为没有凭证。"], "排队问题"), { mode: "background" });
  assert.ok(b.startsWith("补充背景：下面是我之前和 Codex 的一段对话的要点（标题：排队问题"));
  assert.ok(b.endsWith("（背景到此为止。）"));
  assert.ok(!b.includes("复述"));
});

test("a stored conversation that opens with a hand-off note is linked to the one it continues", () => {
  const a = conv(["q", "a"]);
  const b: Conversation = { ...conv([handoffBrief(a) + "now do the next part", "ok"]), id: "chatgpt:y", source: "chatgpt", nativeId: "y" };
  const c: Conversation = { ...conv(["unrelated", "ok", `more context\n${handoffMark("chatgpt:y")}\n${handoffMark("codex:x")}`]), id: "claude:z", source: "claude", nativeId: "z" };
  assert.deepEqual(continuedFrom(a), []);
  assert.deepEqual(continuedFrom(b), ["codex:x"]);
  assert.deepEqual(continuedFrom(c), ["chatgpt:y", "codex:x"]);
  const ch = chains([a, b, c]);
  assert.deepEqual(ch.to.get("codex:x"), ["chatgpt:y", "claude:z"]);
  assert.deepEqual(ch.from.get("claude:z"), ["chatgpt:y", "codex:x"]);
  // The assistant quoting the mark back does not create a link.
  const d: Conversation = { ...conv(["hi", handoffMark("codex:x")]), id: "gemini:w", source: "gemini", nativeId: "w" };
  assert.deepEqual(continuedFrom(d), []);
});

test("each request along the way carries how the reply to it opened, skipping greetings, questions back and code", () => {
  const texts = ["start: build the importer " + "s".repeat(1500), "ok " + "o".repeat(1500)];
  texts.push("use sqlite or files?", "Sure!\n\nFiles are enough here: one NDJSON file, rewritten on change. Want me to start?\n\n```js\nconst x = 1\n```");
  texts.push("and where does it live?", "## Location\n\n- It goes under ~/.local/share/chattrove by default.\n- Override with --library.");
  for (let i = 0; i < 6; i++) texts.push(`later request ${i} ` + "l".repeat(900), `later answer ${i} ` + "m".repeat(900));
  const b = handoffBrief(conv(texts), { maxChars: 9000 });
  assert.ok(b.includes("- use sqlite or files?\n  → Files are enough here: one NDJSON file, rewritten on change."), b.slice(0, 2500));
  assert.ok(b.includes("- and where does it live?\n  → It goes under ~/.local/share/chattrove by default."));
});

test("a session opened with a hand-off note is titled after what it carries on", async () => {
  const { titleFrom } = await import("../src/core/types.ts");
  const note = handoffBrief(conv(["build the importer", "ok"]), {});
  assert.equal(titleFrom(note), "↪ " + conv(["build the importer", "ok"]).title);
  assert.equal(titleFrom(note + "now add the tests\nand docs"), "↪ now add the tests");
  assert.equal(titleFrom("plain first line\nsecond"), "plain first line");
});
