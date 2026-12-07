import type { Conversation, Role, Source } from "./types.ts";

export interface Snippet {
  messageIndex: number;
  role: Role;
  text: string;
  /** `[start, end)` ranges inside `text` to highlight. */
  highlights: [number, number][];
}

export interface SearchResult {
  conversation: Conversation;
  score: number;
  snippet: Snippet | null;
  /** How many messages contain at least one query term. */
  matchedMessages: number;
}

export interface SearchOptions {
  sources?: Source[];
  limit?: number;
  /** Reference time for the recency bonus; defaults to now. */
  now?: number;
}

interface Entry {
  conversation: Conversation;
  title: string;
  messages: string[];
}

export interface SearchIndex {
  entries: Entry[];
}

/** Lower-cases every text once so each query is a plain substring scan. */
const ACCENTED = /[\u00c0-\u024f\u1e00-\u1eff]/g;
const SPECIAL: Record<string, string> = { "đ": "d", "ø": "o", "ł": "l", "ı": "i", "æ": "a", "œ": "o", "þ": "t", "ð": "d" };
const folded = new Map<string, string>();
function base(ch: string): string {
  let out = folded.get(ch);
  if (out === undefined) {
    // Only a letter that maps to exactly one plain letter is replaced, so positions in the text stay the same.
    out = SPECIAL[ch] ?? (ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").length === 1 ? ch.normalize("NFD")[0] : ch);
    folded.set(ch, out);
  }
  return out;
}
/**
 * The form text is compared in: lower case, accents removed ("Café" and "cafe", "Việt" and "viet" match).
 * The result has the same length as `s.toLowerCase()`, so a match position is a position in the original.
 */
export function fold(s: string): string {
  return s.toLowerCase().replace(ACCENTED, base);
}

export function buildIndex(conversations: Conversation[]): SearchIndex {
  return {
    entries: conversations.map((c) => ({
      conversation: c,
      // The project name counts as part of the title, so typing it finds the project's conversations.
      title: fold(c.project ? `${c.title}\n${c.project}` : c.title),
      messages: c.messages.map((m) => fold(m.text)),
    })),
  };
}

/** Splits on whitespace; `"quoted text"` stays one term. Terms are lower-cased and de-duplicated. */
export function parseQuery(query: string): string[] {
  const terms: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(query)) !== null) {
    const t = fold((m[1] ?? m[2]).trim());
    if (t && !terms.includes(t)) terms.push(t);
  }
  return terms;
}

const SNIPPET_BEFORE = 50;
const SNIPPET_AFTER = 130;
const DAY = 86_400_000;

/**
 * Ranked conversations in which every query term appears (in the title or in
 * any message). An empty query returns the most recent conversations.
 */
export function search(index: SearchIndex, query: string, options: SearchOptions = {}): SearchResult[] {
  const terms = parseQuery(query);
  const limit = options.limit ?? 50;
  const now = options.now ?? Date.now();
  const sources = options.sources && options.sources.length ? new Set(options.sources) : null;
  const results: SearchResult[] = [];

  for (const entry of index.entries) {
    const conv = entry.conversation;
    if (sources && !sources.has(conv.source)) continue;

    if (terms.length === 0) {
      results.push({ conversation: conv, score: conv.updatedAt, snippet: null, matchedMessages: 0 });
      continue;
    }

    const found = new Array<boolean>(terms.length).fill(false);
    let score = 0;
    for (let t = 0; t < terms.length; t++) {
      if (entry.title.includes(terms[t])) {
        found[t] = true;
        score += 5;
      }
    }

    let best = -1;
    let bestDistinct = 0;
    let bestHits = 0;
    let matchedMessages = 0;
    for (let i = 0; i < entry.messages.length; i++) {
      const text = entry.messages[i];
      let distinct = 0;
      let hits = 0;
      for (let t = 0; t < terms.length; t++) {
        const n = count(text, terms[t], 10);
        if (n > 0) {
          found[t] = true;
          distinct++;
          hits += n;
        }
      }
      if (distinct === 0) continue;
      matchedMessages++;
      score += Math.min(hits, 10) * 0.3;
      if (distinct > bestDistinct || (distinct === bestDistinct && hits > bestHits)) {
        best = i;
        bestDistinct = distinct;
        bestHits = hits;
      }
    }

    if (found.includes(false)) continue;
    // Several terms in one message is a much stronger sign than the same terms scattered over a long session.
    score += bestDistinct * 3;
    const ageDays = Math.max(0, (now - conv.updatedAt) / DAY);
    score += 2 / (1 + ageDays / 30);

    results.push({
      conversation: conv,
      score,
      snippet: best >= 0 ? snippetFor(conv, entry.messages[best], best, terms) : null,
      matchedMessages,
    });
  }

  results.sort((a, b) => b.score - a.score || b.conversation.updatedAt - a.conversation.updatedAt);
  return results.slice(0, limit);
}

function count(text: string, term: string, cap: number): number {
  let n = 0;
  let from = 0;
  while (n < cap) {
    const i = text.indexOf(term, from);
    if (i < 0) break;
    n++;
    from = i + term.length;
  }
  return n;
}

function snippetFor(conv: Conversation, lower: string, messageIndex: number, terms: string[]): Snippet {
  const original = conv.messages[messageIndex].text;
  let first = -1;
  for (const term of terms) {
    const i = lower.indexOf(term);
    if (i >= 0 && (first < 0 || i < first)) first = i;
  }
  // Lower-casing can change string length for a few characters; fall back to the start if offsets disagree.
  const aligned = lower.length === original.length;
  const start = aligned && first > SNIPPET_BEFORE ? first - SNIPPET_BEFORE : 0;
  const end = Math.min(original.length, start + SNIPPET_BEFORE + SNIPPET_AFTER);
  const text = (start > 0 ? "…" : "") + original.slice(start, end) + (end < original.length ? "…" : "");
  const offset = start > 0 ? 1 - start : 0;
  return {
    messageIndex,
    role: conv.messages[messageIndex].role,
    text,
    highlights: aligned ? highlightRanges(lower.slice(start, end), terms).map(([a, b]) => [a + start + offset, b + start + offset]) : [],
  };
}

/** Sorted, non-overlapping `[start, end)` ranges of every term occurrence in already folded text (see `fold`). */
export function highlightRanges(lower: string, terms: string[]): [number, number][] {
  const ranges: [number, number][] = [];
  for (const term of terms) {
    if (!term) continue;
    let from = 0;
    for (;;) {
      const i = lower.indexOf(term, from);
      if (i < 0) break;
      ranges.push([i, i + term.length]);
      from = i + term.length;
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}
