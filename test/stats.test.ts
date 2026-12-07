import assert from "node:assert/strict";
import { test } from "node:test";
import { dayKey, heatmap, overview, titleWords } from "../src/core/stats.ts";
import type { Conversation } from "../src/core/types.ts";

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 10).getTime();
const conv = (source: Conversation["source"], id: string, title: string, when: number, n = 2, ts = false): Conversation => ({
  id: `${source}:${id}`, source, nativeId: id, title, createdAt: when, updatedAt: when,
  messages: Array.from({ length: n }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: "x", ...(ts ? { ts: when + i * 86_400_000 } : {}) })),
});

test("titleWords drops short words, numbers and filler, and splits Chinese into words", () => {
  assert.deepEqual(titleWords("Fix the Kalman filter in 2026"), ["kalman", "filter"]);
  const zh = titleWords("卡尔曼滤波怎么调参");
  assert.ok(zh.length >= 1 && zh.every((w) => w.length >= 2), zh.join("|"));
  assert.ok(!zh.includes("怎么"));
});

test("overview counts sources, messages, active days and recurring title words", () => {
  const o = overview([
    conv("chatgpt", "a", "Kalman filter tuning", at(2026, 11, 3)),
    conv("claude", "b", "Kalman gain intuition", at(2026, 11, 3), 4),
    conv("claude", "c", "Weekend in Chicago", at(2026, 11, 5)),
    conv("codex", "d", "Review retry logic", at(2026, 11, 7), 3, true),
  ]);
  assert.equal(o.conversations, 4);
  assert.equal(o.messages, 11);
  assert.equal(o.bySource.claude, 2);
  assert.equal(o.bySource.gemini, 0);
  assert.equal(o.days[dayKey(at(2026, 11, 3))], 2);
  // Message timestamps spread a conversation over the days it was active.
  assert.equal(o.days[dayKey(at(2026, 11, 8))], 1);
  assert.equal(o.days[dayKey(at(2026, 11, 9))], 1);
  assert.equal(o.activeDays, 5);
  assert.deepEqual(o.busiest, { day: dayKey(at(2026, 11, 3)), count: 2 });
  assert.deepEqual(o.topics, [{ term: "kalman", count: 2 }]);
});

test("heatmap ends on the current week, Sunday first, and grades days against the busiest", () => {
  const now = at(2026, 12, 2); // a Wednesday
  const days = { [dayKey(at(2026, 12, 1))]: 4, [dayKey(at(2026, 11, 30))]: 1, [dayKey(at(2026, 6, 1))]: 9 };
  const cols = heatmap(days, now, 4);
  assert.equal(cols.length, 4);
  assert.ok(cols.every((c) => c.length === 7));
  const last = cols[3];
  assert.equal(last[0].day, dayKey(at(2026, 11, 29)));
  assert.deepEqual([last[1].level, last[2].level, last[3].level], [1, 4, 0]);
  assert.equal(last[3].future, false);
  assert.equal(last[4].future, true);
  // A day outside the window does not set the scale.
  assert.equal(cols.flat().reduce((n, c) => n + c.count, 0), 5);
});
