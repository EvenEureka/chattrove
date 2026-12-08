import { oneLine } from "./handoff.ts";
import { type Conversation, type Source, SOURCE_LABEL } from "./types.ts";

/**
 * One text, reviewed by several assistants.
 *
 * The same request goes to each assistant, carrying a mark. Their replies come
 * back through the normal sync, are cut into single comments, and each comment
 * is pinned to the words of the text it quotes. Nothing here calls a model:
 * the prompt asks reviewers to quote, and the rest is string matching.
 */

const MARK = /\(ChatTrove · review ([a-z0-9]{4,16})\)/;
const REVISE = /\(ChatTrove · revise ([a-z0-9]{4,16})\)/;
export const reviewMark = (id: string) => `(ChatTrove · review ${id})`;
export const reviseMark = (id: string) => `(ChatTrove · revise ${id})`;

export const newReviewId = (now = Date.now(), rand = Math.random()) => now.toString(36).slice(-6) + Math.floor(rand * 46656).toString(36).padStart(3, "0");

const CJK = /[㐀-鿿぀-ヿ가-힯]/g;
const mostlyCJK = (s: string) => (s.slice(0, 600).match(CJK)?.length ?? 0) / Math.max(1, Math.min(600, s.length)) > 0.2;

export interface Settled {
  quote?: string;
  text: string;
}

export interface ReviewPromptOptions {
  /** What the user wants checked; a default is used when empty. */
  instruction?: string;
  /** Points the user already turned down in earlier rounds. */
  settled?: Settled[];
}

const settledLine = (s: Settled) => `- ${s.quote ? `"${oneLine(s.quote, 80)}": ` : ""}${oneLine(s.text, 160)}`;

export function reviewPrompt(draft: string, id: string, options: ReviewPromptOptions = {}): string {
  const zh = mostlyCJK(draft) || mostlyCJK(options.instruction ?? "");
  const ask = options.instruction?.trim() || (zh ? "请审阅下面这段文字，指出问题并给出修改建议。" : "Please review the text below: point out what is weak and how to fix it.");
  const rules = zh
    ? [
        "请按以下格式回复，方便我逐条处理：",
        "- 用编号列表，一条意见一个编号。",
        "- 每条开头先用双引号原样引用它针对的原文（一个短语或一句，逐字照抄，不要改写、不要省略），然后写意见，可附上建议的改法。",
        "- 针对全文的意见放在最后，写在单独一行“整体”之下。",
        "- 不要重写全文。",
      ]
    : [
        "Reply in this format, so I can go through the comments one at a time:",
        "- A numbered list, one comment per number.",
        "- Start each comment with the exact words of the text it is about, in double quotes (a phrase or one sentence, copied character for character, not paraphrased or shortened). Then the comment, and a suggested rewrite if you have one.",
        '- Comments about the text as a whole go last, under a line that says "General".',
        "- Do not rewrite the whole text.",
      ];
  const settled = options.settled?.length
    ? ["", zh ? "以下意见我已经考虑过并决定不采纳，请不要再提：" : "I have already considered these points and decided against them. Do not raise them again:", ...options.settled.slice(0, 30).map(settledLine)]
    : [];
  return [ask, "", ...rules, ...settled, "", "<text>", draft.trim(), "</text>", "", reviewMark(id)].join("\n");
}

/** The review a conversation belongs to, read from the marked request inside it. */
export function reviewRequest(conv: Conversation): { id: string; draft: string; at: number; reply?: string } | null {
  for (let i = 0; i < conv.messages.length; i++) {
    const m = conv.messages[i];
    if (m.role !== "user" || !m.text.includes("(ChatTrove · review ")) continue;
    const id = MARK.exec(m.text)?.[1];
    if (!id) continue;
    const open = m.text.indexOf("<text>");
    const close = m.text.lastIndexOf("</text>");
    const draft = open >= 0 && close > open ? m.text.slice(open + 6, close).trim() : "";
    const replies: string[] = [];
    for (let j = i + 1; j < conv.messages.length && conv.messages[j].role === "assistant"; j++) replies.push(conv.messages[j].text);
    return { id, draft, at: m.ts ?? conv.createdAt, reply: replies.length ? replies.join("\n\n") : undefined };
  }
  return null;
}

/** True for the conversation that received the decisions of a review. */
export const reviseOf = (conv: Conversation): string | null => {
  for (const m of conv.messages) if (m.role === "user" && m.text.includes("(ChatTrove · revise ")) return REVISE.exec(m.text)?.[1] ?? null;
  return null;
};

export interface Reply {
  source: Source;
  conv: string;
  text: string;
}

export interface FoundReview {
  id: string;
  draft: string;
  at: number;
  /** Conversations the request was sent in, with or without an answer yet. */
  asked: { source: Source; conv: string; answered: boolean }[];
  replies: Reply[];
}

/** Every review in a library, newest first. */
export function findReviews(conversations: Conversation[]): FoundReview[] {
  const by = new Map<string, FoundReview>();
  for (const c of conversations) {
    if (!c.messages.some((m) => m.role === "user" && m.text.includes("(ChatTrove · review "))) continue;
    const r = reviewRequest(c);
    if (!r) continue;
    let f = by.get(r.id);
    if (!f) by.set(r.id, (f = { id: r.id, draft: r.draft, at: r.at, asked: [], replies: [] }));
    if (!f.draft) f.draft = r.draft;
    f.at = Math.min(f.at, r.at);
    f.asked.push({ source: c.source, conv: c.id, answered: !!r.reply });
    if (r.reply) f.replies.push({ source: c.source, conv: c.id, text: r.reply });
  }
  return [...by.values()].sort((a, b) => b.at - a.at);
}

// ── Cutting a reply into comments ────────────────────────────────────────────

const NUMBERED = /^ {0,3}(?:#{1,6} *)?(?:\*\*|__)?(?:\(?(\d{1,2})[.)、:：](?!\d)|(\d{1,2})\*\*[.:：]?) */;
const BULLET = /^ {0,1}[-*•] +/;
const GENERAL = /^[\s#>*_-]*(general|overall|whole[- ]text|big[- ]picture|整体|总体|总评|全文|综合)[^.。!?]{0,40}$/i;
const FENCE = /^ {0,3}(```|~~~)/;

export interface RawComment {
  /** The comment as written, without its number. */
  text: string;
  /** Quoted fragments in it, in order. */
  quotes: string[];
  /** True when it stood under the "General" heading. */
  general: boolean;
}

const QUOTES = [/"([^"\n]{2,400})"/g, /“([^”\n]{2,400})”/g, /「([^」\n]{2,400})」/g, /『([^』\n]{2,400})』/g, /«([^»\n]{2,400})»/g, /`([^`\n]{2,400})`/g];

export function quotesIn(text: string): string[] {
  const found: { at: number; q: string }[] = [];
  for (const re of QUOTES) for (const m of text.matchAll(re)) found.push({ at: m.index, q: m[1].trim() });
  // A block quote: consecutive lines that start with ">".
  for (const m of text.matchAll(/(?:^|\n)((?: {0,3}>[^\n]*\n?)+)/g)) {
    const q = m[1].replace(/^ {0,3}> ?/gm, "").trim();
    if (q.length >= 2) found.push({ at: m.index, q: q.replace(/^["“「]|["”」]$/g, "") });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.q);
}

export function parseComments(reply: string): RawComment[] {
  const lines = reply.replace(/\r\n?/g, "\n").split("\n");
  const cut = (start: RegExp): { text: string; general: boolean }[] => {
    const items: { text: string; general: boolean }[] = [];
    let cur: string[] | null = null;
    let general = false;
    let fenced = false;
    const flush = () => {
      if (cur) items.push({ text: cur.join("\n").trim(), general });
      cur = null;
    };
    for (const line of lines) {
      if (FENCE.test(line)) fenced = !fenced;
      if (!fenced && GENERAL.test(line.replace(/[:：*_]+\s*$/, "")) && !start.test(line)) {
        flush();
        general = true;
        continue;
      }
      if (!fenced && start.test(line)) {
        flush();
        cur = [line.replace(start, "").replace(/^(\*\*|__)\s*/, (m) => m.trim())];
      } else if (cur) cur.push(line);
      else if (general && line.trim()) cur = [line];
    }
    flush();
    return items.filter((i) => i.text.replace(/[*_#\s]/g, "").length > 0);
  };
  let items = cut(NUMBERED);
  if (items.length < 2) {
    const bullets = cut(BULLET);
    if (bullets.length > items.length) items = bullets;
  }
  if (items.length === 0) {
    items = reply
      .split(/\n{2,}/)
      .map((p) => ({ text: p.trim(), general: false }))
      .filter((p) => p.text.length > 0);
  }
  return items.map((i) => ({ text: tidy(i.text), quotes: quotesIn(i.text), general: i.general }));
}

/** Unbalanced bold markers left by cutting off a "**1. …**" prefix. */
function tidy(text: string): string {
  const first = text.split("\n")[0];
  if ((first.match(/\*\*/g)?.length ?? 0) % 2 === 1) return text.replace("**", "");
  return text;
}

// ── Pinning a quote to the text ──────────────────────────────────────────────

export type Fit = "exact" | "loose" | "partial";
export interface Anchor {
  start: number;
  end: number;
  fit: Fit;
}

const FOLD: Record<string, string> = { "“": '"', "”": '"', "„": '"', "‘": "'", "’": "'", "–": "-", "—": "-", "‑": "-", "…": "...", " ": " ", "　": " " };

/** Lower-cased, with quote marks and dashes unified and runs of white space as one space; `map[i]` is where character i came from. */
function fold(s: string): { text: string; map: number[] } {
  let text = "";
  const map: number[] = [];
  let space = true;
  for (let i = 0; i < s.length; i++) {
    const ch = FOLD[s[i]] ?? s[i];
    if (/\s/.test(ch) || ch === "*" || ch === "_") {
      if (ch !== "*" && ch !== "_" && !space) {
        text += " ";
        map.push(i);
        space = true;
      }
      continue;
    }
    for (const c of ch.toLowerCase()) {
      text += c;
      map.push(i);
    }
    space = false;
  }
  map.push(s.length);
  return { text, map };
}

const WORD = /[㐀-鿿぀-ヿ가-힯]|[\p{L}\p{N}]+/gu;
const words = (s: string) => [...s.matchAll(WORD)].map((m) => ({ w: m[0], at: m.index, end: m.index + m[0].length }));

/** Where a quoted fragment sits in the text: word for word, else ignoring case, spacing and quote style, else its longest run of words. */
export function anchor(draft: string, quote: string): Anchor | null {
  const q = quote.trim();
  if (q.length < 2) return null;
  const at = draft.indexOf(q);
  if (at >= 0) return { start: at, end: at + q.length, fit: "exact" };

  const d = fold(draft);
  const span = (a: number, b: number, fit: Fit): Anchor => ({ start: d.map[a], end: d.map[b - 1] + 1, fit });
  const core = (s: string) =>
    fold(s)
      .text.trim()
      .replace(/^[\s"'.,;:!?…(\[-]+|[\s"'.,;:!?…)\]-]+$/g, "");

  const whole = core(q);
  if (whole.length >= 2) {
    const i = d.text.indexOf(whole);
    if (i >= 0) return span(i, i + whole.length, "loose");
  }

  // "first words … last words": both ends found in order.
  const parts = q
    .split(/\.{3,}|…|\[\.\.\.\]|\[…\]/)
    .map(core)
    .filter((p) => p.length >= 2);
  if (parts.length >= 2) {
    const a = d.text.indexOf(parts[0]);
    const b = a >= 0 ? d.text.indexOf(parts[parts.length - 1], a + parts[0].length) : -1;
    if (a >= 0 && b >= 0 && b - a < 1200) return span(a, b + parts[parts.length - 1].length, "loose");
  }

  // A slightly misquoted fragment: the longest run of words the two share.
  const dw = words(d.text);
  const qw = words(whole);
  if (qw.length < 3 || dw.length === 0) return null;
  let best = 0;
  let bestEnd = -1;
  let prev = new Uint16Array(qw.length + 1);
  for (let i = 0; i < dw.length; i++) {
    const row = new Uint16Array(qw.length + 1);
    for (let j = 0; j < qw.length; j++) {
      if (dw[i].w !== qw[j].w) continue;
      row[j + 1] = prev[j] + 1;
      if (row[j + 1] > best) {
        best = row[j + 1];
        bestEnd = i;
      }
    }
    prev = row;
  }
  if (best >= 3 && best / qw.length >= 0.6) return span(dw[bestEnd - best + 1].at, dw[bestEnd].end, "partial");
  return null;
}

// ── The board ────────────────────────────────────────────────────────────────

export interface ReviewComment {
  /** Stable across syncs: the reviewer plus a hash of the comment. */
  key: string;
  source: Source;
  conv: string;
  /** What to show: the comment without the quote it opened with. */
  text: string;
  quote?: string;
  start?: number;
  end?: number;
  fit?: Fit;
  general: boolean;
}

export interface Span {
  start: number;
  end: number;
  /** Reviewers with a comment on this stretch; more than one means they agree it needs work. */
  sources: Source[];
  comments: string[];
}

export interface Board {
  draft: string;
  comments: ReviewComment[];
  /** Stretches of the text with at least one comment, in order, not overlapping. */
  spans: Span[];
  /** Share of non-general comments that found their place. */
  placed: number;
  unplaced: number;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const HAS_CJK = /[㐀-鿿぀-ヿ가-힯]/;
const longEnough = (q: string) => q.length >= (HAS_CJK.test(q) ? 2 : 4);

function place(draft: string, raw: RawComment): { quote: string; a: Anchor } | null {
  for (const q of raw.quotes) {
    if (!longEnough(q)) continue;
    const a = anchor(draft, q);
    if (a) return { quote: q, a };
  }
  return null;
}

/** The comment without the quotation it starts with, which the board shows on the text instead. */
function withoutLead(text: string, quote: string): string {
  const head = text.slice(0, quote.length + 40);
  const at = head.indexOf(quote);
  if (at < 0 || at > 12) return text;
  const rest = text
    .slice(at + quote.length)
    .replace(/^["”」』»`*_]+/, "")
    .replace(/^\s*[-–—:：,，.。→]+\s*/, "")
    .replace(/^\*\*\s*/, "")
    .trim();
  return rest.length >= 2 ? rest : text;
}

export function board(draft: string, replies: Reply[]): Board {
  const comments: ReviewComment[] = [];
  const seen = new Set<string>();
  for (const r of replies) {
    for (const raw of parseComments(r.text)) {
      let key = `${r.source}:${hash(raw.text)}`;
      while (seen.has(key)) key += "+";
      seen.add(key);
      // A comment on the whole text stays off the text, even when it quotes a line in passing.
      const p = raw.general ? null : place(draft, raw);
      comments.push(
        p
          ? { key, source: r.source, conv: r.conv, text: withoutLead(raw.text, p.quote), quote: draft.slice(p.a.start, p.a.end), start: p.a.start, end: p.a.end, fit: p.a.fit, general: raw.general }
          : { key, source: r.source, conv: r.conv, text: raw.text, general: raw.general },
      );
    }
  }
  const pinned = comments.filter((c) => c.start !== undefined);
  const cuts = [...new Set(pinned.flatMap((c) => [c.start!, c.end!]))].sort((a, b) => a - b);
  const spans: Span[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const on = pinned.filter((c) => c.start! <= cuts[i] && c.end! >= cuts[i + 1]);
    if (on.length === 0) continue;
    spans.push({ start: cuts[i], end: cuts[i + 1], sources: [...new Set(on.map((c) => c.source))], comments: on.map((c) => c.key) });
  }
  const specific = comments.filter((c) => !c.general);
  const unplaced = specific.filter((c) => c.start === undefined).length;
  comments.sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || (a.end ?? 0) - (b.end ?? 0));
  return { draft, comments, spans, placed: specific.length ? (specific.length - unplaced) / specific.length : 1, unplaced };
}

/** Other reviewers whose comments touch the same words. */
export function agreeing(b: Board, c: ReviewComment): Source[] {
  if (c.start === undefined) return [];
  const out = new Set<Source>();
  for (const o of b.comments) if (o.source !== c.source && o.start !== undefined && o.start < c.end! && o.end! > c.start) out.add(o.source);
  return [...out];
}

// ── Decisions ────────────────────────────────────────────────────────────────

export type Decision = "accept" | "dismiss";
export type Decisions = Record<string, Decision>;

const names = (sources: Source[], zh: boolean) => {
  const n = sources.map((s) => SOURCE_LABEL[s]);
  if (n.length <= 1) return n.join("");
  return zh ? n.join("、") : n.slice(0, -1).join(", ") + " and " + n[n.length - 1];
};

/**
 * One instruction for whichever assistant does the rewrite: what to apply and
 * what was turned down, in place of pasting every review into it.
 */
export function decisionNote(b: Board, decisions: Decisions, id: string): string {
  const zh = mostlyCJK(b.draft);
  const reviewers = [...new Set(b.comments.map((c) => c.source))];
  const where = (quote: string | undefined) => (quote ? `"${oneLine(quote, 200)}"${zh ? "：" : ": "}` : zh ? "（全文）" : "(whole text) ");
  const row = (c: ReviewComment, n?: number) => {
    const also = agreeing(b, c);
    const who = SOURCE_LABEL[c.source] + (also.length ? (zh ? `；${names(also, zh)}也指出了这里` : `; ${names(also, zh)} flagged the same words`) : "");
    return `${n ? `${n}.` : "-"} ${where(c.quote)}${oneLine(c.text, n ? 600 : 160)} (${who})`;
  };
  /** Comments on overlapping words are one point: the passage once, then what each reviewer said about it. */
  const points = (list: ReviewComment[]): ReviewComment[][] => {
    const groups: ReviewComment[][] = [];
    let end = -1;
    for (const c of list.filter((x) => x.start !== undefined)) {
      if (groups.length && c.start! < end) groups[groups.length - 1].push(c);
      else groups.push([c]);
      end = Math.max(groups[groups.length - 1].length > 1 ? end : -1, c.end!);
    }
    return [...groups, ...list.filter((x) => x.start === undefined).map((x) => [x])];
  };
  const point = (group: ReviewComment[], n?: number): string => {
    if (group.length === 1) return row(group[0], n);
    const passage = b.draft.slice(Math.min(...group.map((c) => c.start!)), Math.max(...group.map((c) => c.end!)));
    return [`${n ? `${n}.` : "-"} ${where(passage).trimEnd()}`, ...group.map((c) => `   - ${SOURCE_LABEL[c.source]}${zh ? "：" : ": "}${oneLine(c.text, n ? 600 : 160)}`)].join("\n");
  };
  const accepted = b.comments.filter((c) => decisions[c.key] === "accept");
  const dismissed = b.comments.filter((c) => decisions[c.key] === "dismiss");
  const head = zh
    ? `我请 ${names(reviewers, zh)} 审阅了下面这段文字，并逐条看过了他们的意见。请据此修改：“采纳”下的每一条都要落实，“不采纳”下的不要动，其他地方不要改。请把修改后的完整文字放在 <revised> 和 </revised> 之间，然后简要列出每条是怎么改的。`
    : `I had the text below reviewed by ${names(reviewers, zh)} and went through their comments one by one. Revise it accordingly: carry out every point under "Apply", leave alone what is under "Do not apply", and change nothing else. Put the full revised text between <revised> and </revised>, then give a short list of what you changed for each point.`;
  const out = [head, "", zh ? "## 采纳" : "## Apply", ...(accepted.length ? points(accepted).map((g, i) => point(g, i + 1)) : [zh ? "（无）" : "(none)"])];
  if (dismissed.length) out.push("", zh ? "## 不采纳（我已决定不改）" : "## Do not apply (I decided against these)", ...points(dismissed).map((g) => point(g)));
  out.push("", "<text>", b.draft, "</text>", "", reviseMark(id));
  return out.join("\n");
}

/** The revised text an assistant returned for the decisions of review `id`, when the library holds it. Newest answer wins. */
export function revisedText(conversations: Conversation[], id: string): { text: string; source: Source; conv: string } | null {
  let best: { text: string; source: Source; conv: string; at: number } | null = null;
  for (const c of conversations) {
    for (let i = 0; i < c.messages.length; i++) {
      const m = c.messages[i];
      if (m.role !== "user" || !m.text.includes(reviseMark(id))) continue;
      for (let j = i + 1; j < c.messages.length && c.messages[j].role === "assistant"; j++) {
        // The last pair of tags: an answer may mention the tags before using them.
        const found = [...c.messages[j].text.matchAll(/<revised>([\s\S]*?)<\/revised>/g)].pop();
        const text = found?.[1].trim();
        if (text && (!best || c.updatedAt >= best.at)) best = { text, source: c.source, conv: c.id, at: c.updatedAt };
      }
    }
  }
  return best && { text: best.text, source: best.source, conv: best.conv };
}

/** What a later round tells the reviewers not to bring up again. */
export function settledFrom(b: Board, decisions: Decisions): Settled[] {
  return b.comments.filter((c) => decisions[c.key] === "dismiss").map((c) => ({ quote: c.quote, text: c.text }));
}

export interface Score {
  source: Source;
  comments: number;
  accepted: number;
  dismissed: number;
  /** Accepted comments on words no other reviewer flagged. */
  onlyOne: number;
}

/** Whose comments the user ended up taking, over every review they went through. */
export function scorecard(rounds: { board: Board; decisions: Decisions }[]): Score[] {
  const by = new Map<Source, Score>();
  for (const { board: b, decisions } of rounds) {
    for (const c of b.comments) {
      let s = by.get(c.source);
      if (!s) by.set(c.source, (s = { source: c.source, comments: 0, accepted: 0, dismissed: 0, onlyOne: 0 }));
      s.comments++;
      if (decisions[c.key] === "accept") {
        s.accepted++;
        if (c.start !== undefined && agreeing(b, c).length === 0) s.onlyOne++;
      } else if (decisions[c.key] === "dismiss") s.dismissed++;
    }
  }
  return [...by.values()].sort((a, b) => b.accepted - a.accepted || b.comments - a.comments);
}

// ── Cross-check: reviewers on each other's comments, names hidden ────────────

const CROSS = /\(ChatTrove · crosscheck ([a-z0-9]{4,16})\)/;
export const crossMark = (id: string) => `(ChatTrove · crosscheck ${id})`;

/** A short name for a comment that gives away neither its author nor its place in anyone's list. */
export const crossLabel = (key: string) => "c" + hash("x" + key).padStart(6, "0").slice(-5);

export type Verdict = "agree" | "partly" | "disagree";
export interface Vote {
  /** The comment voted on. */
  key: string;
  by: Source;
  verdict: Verdict;
  why: string;
}

/**
 * Asks one reviewer what it makes of the comments the others gave. Authors are
 * shown as "Reviewer A", "Reviewer B"; its own comments are left out. Null when
 * nobody else has commented.
 */
export function crossPrompt(b: Board, forSource: Source, id: string): string | null {
  const others = b.comments.filter((c) => c.source !== forSource);
  if (others.length === 0) return null;
  const zh = mostlyCJK(b.draft);
  const alias = new Map<Source, string>();
  for (const c of others) if (!alias.has(c.source)) alias.set(c.source, String.fromCharCode(65 + alias.size));
  const rows = others.map((c) => {
    const who = zh ? `审阅者 ${alias.get(c.source)}` : `Reviewer ${alias.get(c.source)}`;
    const where = c.quote ? `"${oneLine(c.quote, 160)}"` : zh ? "（全文）" : "(whole text)";
    return `[${crossLabel(c.key)}] (${who}) ${where}${zh ? "：" : ": "}${oneLine(c.text, 420)}`;
  });
  const head = zh
    ? [
        "我请了几位审阅者给下面这段文字提意见。以下是其他审阅者的意见（隐去了名字）。请逐条告诉我你是否同意。",
        "",
        "每条意见回复一行，格式严格如下：",
        "[编号] 同意 / 部分同意 / 不同意 — 一句话理由",
        "请就事论事地判断每条意见，即使它和你自己的看法冲突。不要添加其他内容。",
      ]
    : [
        "I asked several reviewers for comments on the text below. Here are the comments of the other reviewers, with their names left out. Tell me, for each one, whether you agree.",
        "",
        "Reply with one line per comment, in exactly this form:",
        "[id] agree / partly / disagree — one sentence saying why",
        "Judge each comment on its merits, also where it goes against what you would say yourself. Add nothing else.",
      ];
  return [...head, "", zh ? "意见：" : "Comments:", ...rows, "", "<text>", b.draft, "</text>", "", crossMark(id)].join("\n");
}

const VERDICTS: [RegExp, Verdict][] = [
  [/^(disagree|不同意|反对)/i, "disagree"],
  [/^(partly|partially|partial|部分同意|部分)/i, "partly"],
  [/^(agree|同意)/i, "agree"],
];

/** The verdict lines of one answer: `[c1a2b] agree — why`, with some tolerance for decoration. */
export function parseVotes(reply: string): { label: string; verdict: Verdict; why: string }[] {
  const out: { label: string; verdict: Verdict; why: string }[] = [];
  for (const line of reply.split("\n")) {
    const m = /^[\s>*\-•\d.)]*\**\[?(c[a-z0-9]{5})\]?\**\s*[:：\-–—]?\s*\**\s*(.*)$/.exec(line);
    if (!m) continue;
    const rest = m[2];
    const v = VERDICTS.find(([re]) => re.test(rest));
    if (!v) continue;
    const why = rest
      .replace(v[0], "")
      .replace(/^[\s*_]*[—–\-:：,，.。;；]?\s*/, "")
      .trim();
    out.push({ label: m[1], verdict: v[1], why });
  }
  return out;
}

export interface CrossState {
  /** Who was asked, and whether they have answered. */
  asked: { source: Source; conv: string; answered: boolean }[];
  votes: Vote[];
}

/** What the reviewers said of each other's comments in review `id`, read from the library. */
export function findCross(conversations: Conversation[], id: string, b: Board): CrossState {
  const byLabel = new Map(b.comments.map((c) => [crossLabel(c.key), c]));
  const state: CrossState = { asked: [], votes: [] };
  const seen = new Set<string>();
  for (const c of [...conversations].sort((x, y) => y.updatedAt - x.updatedAt)) {
    const i = c.messages.findIndex((m) => m.role === "user" && m.text.includes("(ChatTrove · crosscheck ") && CROSS.exec(m.text)?.[1] === id);
    if (i < 0) continue;
    const replies: string[] = [];
    for (let j = i + 1; j < c.messages.length && c.messages[j].role === "assistant"; j++) replies.push(c.messages[j].text);
    state.asked.push({ source: c.source, conv: c.id, answered: replies.length > 0 });
    for (const v of parseVotes(replies.join("\n"))) {
      const target = byLabel.get(v.label);
      // A reviewer has no vote on its own comment, and one vote per comment: the newest conversation wins.
      if (!target || target.source === c.source || seen.has(`${c.source}|${target.key}`)) continue;
      seen.add(`${c.source}|${target.key}`);
      state.votes.push({ key: target.key, by: c.source, verdict: v.verdict, why: v.why });
    }
  }
  return state;
}

/** Reviewers who back a comment: those with a comment on the same words, and those who agreed with it when asked. */
export function backing(b: Board, c: ReviewComment, votes: Vote[]): Source[] {
  const out = new Set(agreeing(b, c));
  for (const v of votes) if (v.key === c.key && v.verdict === "agree") out.add(v.by);
  return [...out];
}
