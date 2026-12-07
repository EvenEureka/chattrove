import assert from "node:assert/strict";
import { test } from "node:test";
import { importText } from "../src/core/importer.ts";
import { probesFor } from "../src/core/locate.ts";
import { markdownFiles, safeName, toMarkdown } from "../src/core/markdown.ts";
import { buildIndex, fold, highlightRanges, search } from "../src/core/search.ts";
import type { Conversation } from "../src/core/types.ts";
import { crc32, zipStore } from "../src/core/zip.ts";

const conv = (id: string, title: string, texts: string[], extra: Partial<Conversation> = {}): Conversation => ({
  id: `claude:${id}`, source: "claude", nativeId: id, title, createdAt: Date.UTC(2026, 10, 3), updatedAt: Date.UTC(2026, 10, 3),
  messages: texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text })), ...extra,
});

test("fold removes accents without moving positions", () => {
  assert.equal(fold("Café Việt Nam Đà Nẵng"), "cafe viet nam da nang");
  assert.equal(fold("Größe"), "große");
  assert.equal(fold("卡尔曼 Kalman"), "卡尔曼 kalman");
  for (const s of ["Café Việt Nam Đà Nẵng", "naïve façade Škoda"]) assert.equal(fold(s).length, s.length);
});

test("search matches with or without accents, either way round, and highlights the original word", () => {
  const index = buildIndex([conv("a", "Du lịch Đà Nẵng", ["Gợi ý quán cà phê ở Đà Nẵng", "Thử quán Cộng Cà Phê."]), conv("b", "Resume tips", ["How do I describe a cafe job?", "Lead with what you ran."])]);
  assert.deepEqual(search(index, "da nang ca phe").map((r) => r.conversation.nativeId), ["a"]);
  assert.deepEqual(search(index, "café").map((r) => r.conversation.nativeId).sort(), ["b"]);
  const r = search(index, "cà phê")[0];
  assert.equal(r.conversation.nativeId, "a");
  const marked = r.snippet!.highlights.map(([x, y]) => r.snippet!.text.slice(x, y));
  assert.ok(marked.some((w) => fold(w) === "ca"), marked.join("|"));
  assert.deepEqual(highlightRanges(fold("Một quán CÀ PHÊ"), ["ca", "phe"]).map(([x, y]) => "Một quán CÀ PHÊ".slice(x, y)), ["CÀ", "PHÊ"]);
});

test("probes carry the page's spelling, not the folded word that was typed", () => {
  const probes = probesFor("Thử quán Cộng Cà Phê ở trung tâm.", ["phe"]);
  assert.equal(probes[probes.length - 1], "phê");
});

test("a Chatrove / Gemini Vault archive is recognised and imported", () => {
  const archive = {
    export_metadata: { version: "1.0.0", account_email: "someone@example.com", total_conversations: 3 },
    conversations: [
      {
        id: "abc123", title: "Async tutorial", created_time: 1736937600000, updated_time: 1736937665000,
        messages: [{ role: "user", content: "Explain async", timestamp: 1736937600000 }, { role: "assistant", content: "Here is how.", timestamp: 1736937665000 }],
        canvas_artifacts: [{ id: "k", type: "code", content: "```python\nimport asyncio\n```", parent_message_index: 1 }],
      },
      { id: "empty", title: "nothing", messages: [] },
      { id: "m2", title: "", messages: [{ role: "model", content: "Only an answer" }] },
    ],
  };
  const r = importText("gemini_vault_archive_20260601.json", JSON.stringify(archive, null, 2));
  assert.equal(r.kind, "chatrove-archive");
  assert.equal(r.skipped, 1);
  assert.equal(r.conversations.length, 2);
  const c = r.conversations[0];
  assert.equal(c.id, "gemini:abc123");
  assert.equal(c.updatedAt, 1736937665000);
  assert.equal(c.messages.length, 2);
  assert.ok(c.messages[1].text.endsWith("import asyncio\n```"), "the canvas document stays with its answer");
  assert.equal(c.messages[1].ts, 1736937665000);
  assert.equal(r.conversations[1].title, "Only an answer");
  // That tool files imports from other assistants under accounts named after them.
  const gpt = importText("x.json", JSON.stringify({ ...archive, export_metadata: { account_email: "ChatGPT" } }));
  assert.equal(gpt.conversations[0].source, "chatgpt");
  // Other JSON objects are not mistaken for it.
  assert.equal(importText("x.json", JSON.stringify({ export_metadata: 1, conversations: "no" })).kind !== "chatrove-archive", true);
});

test("a conversation becomes a Markdown note with a header and one section per message", () => {
  const md = toMarkdown(conv("a", 'Fix: "retry" logic', ["Why does it loop?", "Because the counter never resets.\n\n```py\nn = 0\n```"], { url: "https://claude.ai/chat/a" }));
  assert.ok(md.startsWith('---\ntitle: "Fix: \\"retry\\" logic"\nsource: claude\ncreated: 2026-11-03T00:00:00.000Z'));
  assert.ok(md.includes("url: https://claude.ai/chat/a"));
  assert.ok(md.includes("## You\n\nWhy does it loop?"));
  assert.ok(md.includes("## Claude\n\nBecause the counter never resets."));
  assert.equal(safeName('a/b:c*?"<>| d'), "a b c d");
  assert.equal(safeName("  ..."), "untitled");
  const files = markdownFiles([conv("a", "Same", ["q", "a"]), conv("b", "same", ["q", "a"]), conv("c", "Other/Name", ["q", "a"])]);
  assert.deepEqual(files.map((f) => f.name), ["Claude/2026-11-03 Same.md", "Claude/2026-11-03 same (2).md", "Claude/2026-11-03 Other Name.md"]);
});

test("the zip holds every file, readable by a standard reader", async () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const files = [{ name: "Claude/笔记 one.md", text: "# 你好\nfirst" }, { name: "b.md", text: "second" }];
  const zip = zipStore(files, new Date(2026, 11, 6, 10, 30, 0));
  const view = new DataView(zip.buffer);
  // End record → central directory → each stored file.
  const end = zip.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), 2);
  let at = view.getUint32(end + 16, true);
  const dec = new TextDecoder();
  for (const f of files) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const nameLen = view.getUint16(at + 28, true);
    const size = view.getUint32(at + 24, true);
    const local = view.getUint32(at + 42, true);
    assert.equal(dec.decode(zip.subarray(at + 46, at + 46 + nameLen)), f.name);
    const dataAt = local + 30 + view.getUint16(local + 26, true);
    assert.equal(dec.decode(zip.subarray(dataAt, dataAt + size)), f.text);
    assert.equal(view.getUint32(at + 16, true), crc32(zip.subarray(dataAt, dataAt + size)));
    at += 46 + nameLen;
  }
});
