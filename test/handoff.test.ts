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
