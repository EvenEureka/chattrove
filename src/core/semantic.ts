import type { Conversation, Source } from "./types.ts";

/** One piece of a conversation that gets its own embedding. */
export interface Chunk {
  /** Index of the user message the chunk is built around. */
  messageIndex: number;
  text: string;
}

const PART_CHARS = 600;
const MAX_CHUNKS = 24;

/**
 * Splits a conversation into question-and-answer pieces. People remember a
 * conversation by what they asked, so each piece is one user message plus the
 * start of the reply, with the title in front for context.
 */
export function chunksFor(conv: Conversation): Chunk[] {
  const chunks: Chunk[] = [];
  conv.messages.forEach((m, i) => {
    if (m.role !== "user") return;
    const reply = conv.messages[i + 1]?.role === "assistant" ? conv.messages[i + 1].text.slice(0, PART_CHARS) : "";
    chunks.push({ messageIndex: i, text: [conv.title, m.text.slice(0, PART_CHARS), reply].filter(Boolean).join("\n") });
  });
  if (chunks.length === 0 && (conv.messages.length || conv.title)) {
    chunks.push({ messageIndex: 0, text: [conv.title, conv.messages[0]?.text.slice(0, PART_CHARS * 2) ?? ""].filter(Boolean).join("\n") });
  }
  if (chunks.length <= MAX_CHUNKS) return chunks;
  // A very long conversation: keep an even sample, always including the first and the last piece.
  const out: Chunk[] = [];
  for (let k = 0; k < MAX_CHUNKS; k++) out.push(chunks[Math.round((k * (chunks.length - 1)) / (MAX_CHUNKS - 1))]);
  return out;
}

/** The stored embeddings of one conversation: `messageIndex.length` unit vectors of `dim` numbers, back to back. */
export interface ConvVectors {
  id: string;
  source: Source;
  updatedAt: number;
  messageIndex: number[];
  dim: number;
  vecs: Float32Array;
}

export interface SemanticMatch {
  id: string;
  score: number;
  messageIndex: number;
}

export interface MatchOptions {
  sources?: Source[];
  exclude?: Set<string>;
  limit?: number;
  /** Lowest score that counts at all. */
  floor?: number;
  /** A match must score within this much of the best one. */
  band?: number;
}

/**
 * Conversations closest in meaning to the query, best first. Each conversation
 * is scored by its best piece. Scores of this model family sit in a narrow
 * band, so the cut-off is relative to the best match as well as absolute.
 */
export function topMatches(all: Iterable<ConvVectors>, query: Float32Array, options: MatchOptions = {}): SemanticMatch[] {
  const sources = options.sources && options.sources.length ? new Set(options.sources) : null;
  const matches: SemanticMatch[] = [];
  let best = -Infinity;
  for (const v of all) {
    if (sources && !sources.has(v.source)) continue;
    let top = -Infinity;
    let at = 0;
    for (let c = 0; c < v.messageIndex.length; c++) {
      let dot = 0;
      const base = c * v.dim;
      for (let k = 0; k < v.dim; k++) dot += v.vecs[base + k] * query[k];
      if (dot > top) {
        top = dot;
        at = c;
      }
    }
    if (top === -Infinity) continue;
    if (top > best) best = top;
    if (options.exclude?.has(v.id)) continue;
    matches.push({ id: v.id, score: top, messageIndex: v.messageIndex[at] });
  }
  const floor = Math.max(options.floor ?? 0.8, best - (options.band ?? 0.05));
  return matches
    .filter((m) => m.score >= floor)
    .sort((a, b) => b.score - a.score)
    .slice(0, options.limit ?? 8);
}
