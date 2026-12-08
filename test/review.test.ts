import assert from "node:assert/strict";
import { test } from "node:test";
import { agreeing, anchor, board, decisionNote, findReviews, parseComments, quotesIn, reviewPrompt, reviewRequest, revisedText, scorecard, settledFrom } from "../src/core/review.ts";
import type { Conversation, Source } from "../src/core/types.ts";

const DRAFT = [
  "Hi, I'm Maya Chen, a second-year master's student. I am very passionate about machine learning.",
  "",
  "During my internship, I helped with various tasks related to the ranking model. My work improved the click-through rate.",
  "",
  "I also built a open-source tool called PaperTrail. It is used by many people around the world.",
].join("\n");

const conv = (source: Source, id: string, texts: string[]): Conversation => ({
  id: `${source}:${id}`,
  source,
  nativeId: id,
  title: "review",
  createdAt: 10,
  updatedAt: 10,
  messages: texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text })),
});

test("the request carries the text, the format rules and a mark, and is read back from a conversation", () => {
  const p = reviewPrompt(DRAFT, "abc123", { instruction: "Check my intro." });
  assert.ok(p.startsWith("Check my intro."));
  assert.match(p, /in double quotes/);
  assert.ok(p.endsWith("(ChatTrove · review abc123)"));
  const r = reviewRequest(conv("claude", "1", [p, '1. "very passionate" is a cliché.']));
  assert.equal(r?.id, "abc123");
  assert.equal(r?.draft, DRAFT);
  assert.match(r?.reply ?? "", /cliché/);
  assert.equal(reviewRequest(conv("claude", "2", ["hello", "hi"])), null);
});

test("a Chinese text gets Chinese rules, and settled points are passed on", () => {
  const p = reviewPrompt("大家好，我叫陈玛雅，是一名计算机专业的硕士二年级学生，非常热爱机器学习。", "abc123", { settled: [{ quote: "非常热爱", text: "太空泛，建议删掉" }] });
  assert.match(p, /用编号列表/);
  assert.match(p, /请不要再提/);
  assert.match(p, /- "非常热爱": 太空泛/);
});

test("quotes are found in straight, curly, CJK and block-quote form", () => {
  assert.deepEqual(quotesIn('"one two" then “three four” then 「五六」'), ["one two", "three four", "五六"]);
  assert.deepEqual(quotesIn("> a quoted line\n> goes on\n\nmy comment"), ["a quoted line\ngoes on"]);
});

test("a numbered reply is cut into comments, with general ones marked", () => {
  const reply = [
    "Here is my review.",
    "",
    '1. "very passionate about machine learning" — a cliché. Try: "I work on ranking models."',
    "   A second line of the same comment.",
    '2. **"My work improved the click-through rate."** By how much?',
    "",
    "**General**",
    "",
    "3. It reads like a list of adjectives.",
    "4. Too long for 60 seconds.",
  ].join("\n");
  const c = parseComments(reply);
  assert.equal(c.length, 4);
  assert.match(c[0].text, /second line/);
  assert.equal(c[0].quotes[0], "very passionate about machine learning");
  assert.deepEqual(
    c.map((x) => x.general),
    [false, false, true, true],
  );
  assert.ok(!c[1].text.startsWith("2."));
});

test("header-style and bullet-style replies are cut too", () => {
  const headers = '### 1. "various tasks"\nToo vague.\n\n### 2. "a open-source"\nGrammar: an.\n\n### General\nGood length.';
  const h = parseComments(headers);
  assert.equal(h.length, 3);
  assert.equal(h[2].general, true);
  const bullets = '- "various tasks": vague\n- "a open-source": should be "an open-source"';
  assert.equal(parseComments(bullets).length, 2);
});

test("a quote is pinned exactly, loosely, across an ellipsis, or by its longest run of words", () => {
  assert.equal(anchor(DRAFT, "very passionate")?.fit, "exact");
  const loose = anchor(DRAFT, "I’m Maya   Chen, a Second-year");
  assert.equal(loose?.fit, "loose");
  assert.equal(DRAFT.slice(loose!.start, loose!.end), "I'm Maya Chen, a second-year");
  const gap = anchor(DRAFT, "During my internship ... the ranking model.");
  assert.equal(DRAFT.slice(gap!.start, gap!.end), "During my internship, I helped with various tasks related to the ranking model");
  const partial = anchor(DRAFT, "I helped with several tasks related to the ranking model");
  assert.equal(partial?.fit, "partial");
  assert.equal(DRAFT.slice(partial!.start, partial!.end), "tasks related to the ranking model");
  assert.equal(anchor(DRAFT, "I led a team of five engineers"), null);
});

test("the board pins comments, shows where reviewers agree, and keeps the rest unplaced", () => {
  const b = board(DRAFT, [
    { source: "claude", conv: "claude:1", text: '1. "very passionate about machine learning" — cliché.\n2. "improved the click-through rate" — by how much?\n\nGeneral\n3. Too many adjectives.' },
    { source: "chatgpt", conv: "chatgpt:1", text: '1. "My work improved the click-through rate." Give a number.\n2. "a open-source" should be "an open-source".\n3. "something not in the text" is odd.' },
  ]);
  assert.equal(b.comments.length, 6);
  assert.equal(b.unplaced, 1);
  assert.equal(b.placed, 4 / 5);
  const both = b.spans.filter((s) => s.sources.length === 2);
  assert.equal(both.length, 1);
  assert.equal(DRAFT.slice(both[0].start, both[0].end), "improved the click-through rate");
  for (let i = 1; i < b.spans.length; i++) assert.ok(b.spans[i].start >= b.spans[i - 1].end);
  const ctr = b.comments.find((c) => c.source === "claude" && c.quote?.includes("click"))!;
  assert.deepEqual(agreeing(b, ctr), ["chatgpt"]);
  assert.equal(ctr.text, "by how much?");
  // The rewrite in quotes does not win over the original words.
  assert.equal(b.comments.find((c) => c.text.includes("an open-source"))?.quote, "a open-source");
  // Keys stay the same when the same replies are read again.
  const again = board(DRAFT, [{ source: "claude", conv: "claude:1", text: '1. "very passionate about machine learning" — cliché.' }]);
  assert.ok(b.comments.some((c) => c.key === again.comments[0].key));
});

test("decisions become one instruction, and dismissed points are carried to the next round", () => {
  const b = board(DRAFT, [
    { source: "claude", conv: "claude:1", text: '1. "very passionate about machine learning" — cliché.\n2. "improved the click-through rate" — by how much?' },
    { source: "chatgpt", conv: "chatgpt:1", text: '1. "My work improved the click-through rate." Give a number.' },
  ]);
  const [cliche, ctr1, ctr2] = [b.comments.find((c) => c.text.includes("cliché"))!, ...b.comments.filter((c) => c.quote?.includes("click"))];
  const decisions = { [cliche.key]: "dismiss", [ctr1.key]: "accept" } as const;
  const note = decisionNote(b, decisions, "abc123");
  assert.match(note, /reviewed by (Claude and ChatGPT|ChatGPT and Claude)/);
  assert.match(note, /## Apply\n1\. "/);
  assert.match(note, /flagged the same words/);
  assert.match(note, /## Do not apply[^\n]*\n- "very passionate about machine learning": cliché\. \(Claude\)/);
  assert.ok(note.includes(DRAFT));
  assert.ok(note.endsWith("(ChatTrove · revise abc123)"));
  assert.ok(!note.includes(ctr2.text) || ctr1.text === ctr2.text);
  assert.deepEqual(settledFrom(b, decisions), [{ quote: "very passionate about machine learning", text: "cliché." }]);
  const score = scorecard([{ board: b, decisions }]);
  const of = (s: Source) => score.find((x) => x.source === s)!;
  assert.equal(of(ctr1.source).accepted, 1);
  assert.equal(of("claude").dismissed, 1);
  assert.equal(of(ctr1.source).onlyOne, 0);
});

test("reviews are collected from a library by their mark", () => {
  const p = reviewPrompt(DRAFT, "abc123");
  const found = findReviews([conv("claude", "1", [p, '1. "very passionate" cliché']), conv("chatgpt", "2", [p]), conv("gemini", "3", ["unrelated", "ok"]), conv("gemini", "4", [reviewPrompt("Other text here.", "zzz999"), "1. fine"])]);
  assert.equal(found.length, 2);
  const r = found.find((f) => f.id === "abc123")!;
  assert.equal(r.draft, DRAFT);
  assert.equal(r.asked.length, 2);
  assert.equal(r.replies.length, 1);
  assert.equal(r.asked.find((a) => a.source === "chatgpt")?.answered, false);
});

test("the rewrite an assistant returns for the decisions is read back for the next round", () => {
  const b = board(DRAFT, [{ source: "claude", conv: "claude:1", text: '1. "a open-source" should be "an open-source".' }]);
  const note = decisionNote(b, { [b.comments[0].key]: "accept" }, "abc123");
  assert.match(note, /between <revised> and <\/revised>/);
  const answered = conv("gemini", "9", [note, "Here it is.\n\n<revised>\nI also built an open-source tool.\n</revised>\n\n1. a → an"]);
  assert.deepEqual(revisedText([conv("claude", "1", ["hello", "hi"]), answered], "abc123"), { text: "I also built an open-source tool.", source: "gemini", conv: "gemini:9" });
  assert.equal(revisedText([answered], "zzz999"), null);
  assert.equal(revisedText([conv("gemini", "9", [note])], "abc123"), null);
});

test("comments on the same words are one point in the instruction", () => {
  const b = board(DRAFT, [
    { source: "claude", conv: "claude:1", text: '1. "improved the click-through rate" — by how much?\n2. "a open-source" should be "an open-source".' },
    { source: "chatgpt", conv: "chatgpt:1", text: '1. "My work improved the click-through rate." Give a number.' },
  ]);
  const note = decisionNote(b, Object.fromEntries(b.comments.map((c) => [c.key, "accept"])), "abc123");
  assert.match(note, /## Apply\n1\. "My work improved the click-through rate\.":\n   - (ChatGPT: Give a number\.\n   - Claude: by how much\?|Claude: by how much\?\n   - ChatGPT: Give a number\.)\n2\. "a open-source": should be "an open-source"\. \(Claude\)\n/);
  assert.equal((note.match(/^\d+\. /gm) ?? []).length, 2);
});

test("reviewers are asked about each other's comments without names, and their verdicts are read back", async () => {
  const { backing, crossLabel, crossPrompt, findCross, parseVotes } = await import("../src/core/review.ts");
  const b = board(DRAFT, [
    { source: "claude", conv: "claude:1", text: '1. "very passionate about machine learning" — cliché.\n2. "a open-source" should be "an open-source".' },
    { source: "chatgpt", conv: "chatgpt:1", text: '1. "My work improved the click-through rate." Give a number.' },
  ]);
  const [cliche, article, number] = ["cliché", "an open-source", "Give a number"].map((t) => b.comments.find((c) => c.text.includes(t))!);
  const forChatgpt = crossPrompt(b, "chatgpt", "abc123")!;
  // ChatGPT is shown Claude's two comments, not its own, and no name.
  assert.ok(forChatgpt.includes(`[${crossLabel(cliche.key)}] (Reviewer A) "very passionate about machine learning": cliché.`));
  assert.ok(forChatgpt.includes(`[${crossLabel(article.key)}]`));
  assert.ok(!forChatgpt.includes(crossLabel(number.key)));
  assert.ok(!/Claude|ChatGPT/.test(forChatgpt));
  assert.ok(forChatgpt.endsWith("(ChatTrove · crosscheck abc123)"));
  assert.equal(crossPrompt(board(DRAFT, [{ source: "claude", conv: "claude:1", text: '1. "a open-source" fix.' }]), "claude", "abc123"), null);

  const answer = [`[${crossLabel(cliche.key)}] disagree — it is honest and short.`, `**[${crossLabel(article.key)}]** Agree: plain grammar.`, `- ${crossLabel(number.key)}: partly, a range is enough.`, "[czzzzz] agree — no such comment"].join("\n");
  assert.deepEqual(
    parseVotes(answer).map((v) => [v.verdict, v.why]),
    [["disagree", "it is honest and short."], ["agree", "plain grammar."], ["partly", "a range is enough."], ["agree", "no such comment"]],
  );
  assert.deepEqual(parseVotes("[cabcde] 不同意 — 太空泛\n[cabcdf] 部分同意：可以更短\n[cabcdg] 同意").map((v) => v.verdict), ["disagree", "partly", "agree"]);

  const state = findCross([conv("chatgpt", "x1", [forChatgpt, answer]), conv("claude", "x2", [crossPrompt(b, "claude", "abc123")!]), conv("gemini", "x3", ["hi", "hello"])], "abc123", b);
  assert.deepEqual(state.asked.map((a) => [a.source, a.answered]).sort(), [["chatgpt", true], ["claude", false]]);
  // The vote on its own comment and the one on an unknown comment are dropped.
  assert.deepEqual(state.votes.map((v) => [v.key, v.by, v.verdict]).sort(), [[article.key, "chatgpt", "agree"], [cliche.key, "chatgpt", "disagree"]].sort());
  assert.deepEqual(backing(b, article, state.votes), ["chatgpt"]);
  assert.deepEqual(backing(b, cliche, state.votes), []);
});
