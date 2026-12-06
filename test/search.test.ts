import assert from "node:assert/strict";
import { test } from "node:test";
import { bundleHeader, importText } from "../src/core/importer.ts";
import { buildIndex, highlightRanges, parseQuery, search } from "../src/core/search.ts";
import type { Conversation, Source } from "../src/core/types.ts";

const NOW = Date.parse("2026-12-01T00:00:00Z");
const DAY = 86_400_000;

function conv(source: Source, id: string, title: string, texts: string[], ageDays = 1): Conversation {
  return {
    id: `${source}:${id}`,
    source,
    nativeId: id,
    title,
    createdAt: NOW - ageDays * DAY,
    updatedAt: NOW - ageDays * DAY,
    messages: texts.map((text, i) => ({ role: i % 2 === 0 ? "user" : "assistant", text })),
  };
}

const corpus = [
  conv("chatgpt", "a", "Kalman filter intuition", ["explain the Kalman gain", "It weighs the measurement against the prediction."]),
  conv("claude", "b", "论文摘要修改", ["帮我改一下摘要，主线是多径时延估计", "先用两句话说清主线。"]),
  conv("codex", "c", "review retry logic", ["review the retry logic", "The backoff never resets after a success."]),
  conv("claude-code", "d", "qsub 作业排查", ["qsub 提交后一直 Eqw", "需要先 kinit 再 aklog 拿到 AFS token。"]),
  conv("gemini", "e", "Trip plan", ["plan a weekend", "Kalman is not relevant here, but retry the booking."], 300),
];
const index = buildIndex(corpus);
const ids = (q: string, sources?: Source[]) => search(index, q, { now: NOW, sources }).map((r) => r.conversation.nativeId);

test("finds one conversation across five assistants by something said inside it", () => {
  assert.deepEqual(ids("aklog"), ["d"]);
  assert.deepEqual(ids("backoff"), ["c"]);
});

test("Chinese text is found by substring, with no word segmentation needed", () => {
  assert.deepEqual(ids("时延估计"), ["b"]);
  assert.deepEqual(ids("摘要 主线"), ["b"]);
});

test("matching ignores case", () => {
  assert.deepEqual(ids("AFS TOKEN"), ["d"]);
});

test("every term must appear somewhere in the conversation", () => {
  assert.deepEqual(ids("kalman gain"), ["a"]);
  assert.deepEqual(ids("kalman backoff"), []);
});

test("a quoted phrase must appear as written", () => {
  assert.deepEqual(ids('"retry logic"'), ["c"]);
  assert.deepEqual(ids('"logic retry"'), []);
});

test("a title match and a recent date outrank a passing mention in an old chat", () => {
  assert.deepEqual(ids("kalman"), ["a", "e"]);
});

test("results can be limited to chosen assistants", () => {
  assert.deepEqual(ids("retry", ["gemini"]), ["e"]);
});

test("an empty query lists conversations newest first", () => {
  const all = search(index, "  ", { now: NOW }).map((r) => r.conversation.nativeId);
  assert.equal(all.length, 5);
  assert.equal(all[all.length - 1], "e");
});

test("the snippet comes from the matching message and marks the match", () => {
  const [r] = search(index, "aklog", { now: NOW });
  assert.ok(r.snippet);
  assert.equal(r.snippet.messageIndex, 1);
  assert.equal(r.snippet.role, "assistant");
  const [[a, b]] = r.snippet.highlights;
  assert.equal(r.snippet.text.slice(a, b), "aklog");
});

test("the snippet of a long message is a window around the match", () => {
  const long = "x".repeat(500) + " needle " + "y".repeat(500);
  const idx = buildIndex([conv("chatgpt", "long", "t", [long])]);
  const [r] = search(idx, "needle", { now: NOW });
  assert.ok(r.snippet);
  assert.ok(r.snippet.text.length < 200);
  assert.ok(r.snippet.text.startsWith("…") && r.snippet.text.endsWith("…"));
  const [[a, b]] = r.snippet.highlights;
  assert.equal(r.snippet.text.slice(a, b), "needle");
});

test("parseQuery splits terms, keeps phrases, drops duplicates", () => {
  assert.deepEqual(parseQuery('  Foo "bar baz" foo '), ["foo", "bar baz"]);
});

test("highlightRanges merges overlapping matches", () => {
  assert.deepEqual(highlightRanges("abcabc", ["abc", "bca"]), [[0, 6]]);
});

test("import: a bundle round-trips conversations and reports bad lines", () => {
  const text = [bundleHeader(), JSON.stringify(corpus[0]), "{not json", JSON.stringify({ id: 1 }), JSON.stringify(corpus[3])].join("\n");
  const r = importText("x.ndjson", text);
  assert.equal(r.kind, "bundle");
  assert.deepEqual(r.conversations.map((c) => c.id), ["chatgpt:a", "claude-code:d"]);
  assert.equal(r.skipped, 2);
});

test("import: recognises official ChatGPT and Claude exports by content", () => {
  const chatgpt = importText(
    "conversations.json",
    JSON.stringify([
      {
        id: "c-9",
        title: "T",
        current_node: "n1",
        mapping: { n1: { id: "n1", parent: null, message: { author: { role: "user" }, content: { content_type: "text", parts: ["hello"] } } } },
      },
      { id: "empty", mapping: {} },
    ]),
  );
  assert.equal(chatgpt.kind, "chatgpt-export");
  assert.deepEqual(chatgpt.conversations.map((c) => c.id), ["chatgpt:c-9"]);
  assert.equal(chatgpt.skipped, 1);

  const claude = importText("conversations.json", JSON.stringify([{ uuid: "u-9", name: "N", chat_messages: [{ sender: "human", text: "hi" }] }]));
  assert.equal(claude.kind, "claude-export");
  assert.deepEqual(claude.conversations.map((c) => c.id), ["claude:u-9"]);
});

test("import: recognises a raw Claude Code or Codex session file", () => {
  const cc = importText("/x/abc.jsonl", JSON.stringify({ type: "user", message: { role: "user", content: "hi there" } }));
  assert.equal(cc.kind, "claude-code");
  assert.equal(cc.conversations[0].id, "claude-code:abc");

  const cx = importText(
    "rollout-1.jsonl",
    [
      JSON.stringify({ type: "session_meta", payload: { id: "th-9" } }),
      JSON.stringify({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "hi" }] } }),
    ].join("\n"),
  );
  assert.equal(cx.kind, "codex");
  assert.equal(cx.conversations[0].id, "codex:th-9");
});

test("import: an unrelated file is reported as unknown, not as an error", () => {
  assert.equal(importText("notes.txt", "hello world").kind, "unknown");
  assert.equal(importText("data.json", "[1,2,3]").kind, "unknown");
});

test("a conversation known only by its title is still found and listed", () => {
  const stub = conv("gemini", "stub", "Avis versus Payless", []);
  const idx = buildIndex([stub, corpus[0]]);
  const [r] = search(idx, "payless", { now: NOW });
  assert.equal(r.conversation.nativeId, "stub");
  assert.equal(r.snippet, null);
  assert.equal(search(idx, "", { now: NOW }).length, 2);
});
