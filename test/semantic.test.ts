import assert from "node:assert/strict";
import { test } from "node:test";
import { chunksFor, type ConvVectors, topMatches } from "../src/core/semantic.ts";
import type { Conversation } from "../src/core/types.ts";

const conv = (n: number): Conversation => ({
  id: "chatgpt:x",
  source: "chatgpt",
  nativeId: "x",
  title: "Title",
  createdAt: 1,
  updatedAt: 1,
  messages: Array.from({ length: n * 2 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `${i % 2 ? "answer" : "question"} ${i >> 1}` })),
});

test("each question becomes one piece, with its title and the start of the answer", () => {
  const chunks = chunksFor(conv(2));
  assert.deepEqual(chunks, [
    { messageIndex: 0, text: "Title\nquestion 0\nanswer 0" },
    { messageIndex: 2, text: "Title\nquestion 1\nanswer 1" },
  ]);
});

test("a very long conversation is sampled evenly and keeps its first and last question", () => {
  const chunks = chunksFor(conv(100));
  assert.equal(chunks.length, 24);
  assert.equal(chunks[0].messageIndex, 0);
  assert.equal(chunks[23].messageIndex, 198);
});

test("a conversation known only by title still gets one piece", () => {
  const c = conv(0);
  assert.deepEqual(chunksFor(c), [{ messageIndex: 0, text: "Title" }]);
});

const vec = (id: string, rows: number[][], source: ConvVectors["source"] = "chatgpt"): ConvVectors => ({
  id,
  source,
  updatedAt: 1,
  messageIndex: rows.map((_, i) => i * 2),
  dim: 2,
  vecs: new Float32Array(rows.flat()),
});
const unit = (deg: number) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];

test("ranks conversations by their closest piece and says which message it was", () => {
  const all = [vec("a", [unit(80), unit(5)]), vec("b", [unit(15)]), vec("c", [unit(90)])];
  const m = topMatches(all, new Float32Array(unit(0)), { floor: 0.5, band: 1 });
  assert.deepEqual(m.map((x) => x.id), ["a", "b"]);
  assert.equal(m[0].messageIndex, 2);
});

test("keeps only matches near the best one, and can skip sources and already-shown conversations", () => {
  const all = [vec("a", [unit(2)]), vec("b", [unit(10)]), vec("c", [unit(30)]), vec("g", [unit(3)], "gemini")];
  const q = new Float32Array(unit(0));
  assert.deepEqual(topMatches(all, q).map((x) => x.id), ["a", "g", "b"]);
  assert.deepEqual(topMatches(all, q, { sources: ["chatgpt"] }).map((x) => x.id), ["a", "b"]);
  // Excluding the best match does not loosen the cut-off for the rest.
  assert.deepEqual(topMatches(all, q, { exclude: new Set(["a"]), band: 0.0005 }).map((x) => x.id), []);
});
