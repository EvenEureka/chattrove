import { type Conversation, type Source, zeroCounts } from "./types.ts";

/** A summary of a library, for the overview shown when no conversation is open. */
export interface Overview {
  conversations: number;
  messages: number;
  bySource: Record<Source, number>;
  /** Conversations active on each local day, keyed `YYYY-MM-DD`. */
  days: Record<string, number>;
  /** Number of days with at least one conversation. */
  activeDays: number;
  busiest: { day: string; count: number } | null;
  /** Words that recur in conversation titles, most frequent first. */
  topics: { term: string; count: number }[];
}

const STOP = new Set(
  (
    "the and for with from into that this what when where which while how why who are was were not you your can could should would will have has had use using used about does did get got make made new one two " +
    "untitled chat conversation question help please need want fix add update change write code file error issue problem using between without " +
    "一下 一个 这个 那个 怎么 如何 什么 为什么 可以 是否 我们 你们 他们 问题 帮我 请问 关于 以及 或者 还是 进行 使用 实现 修改 需要 能否 的话 一些 这些 那些 没有 不是 就是"
  ).split(" "),
);

export const dayKey = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

let segmenter: Intl.Segmenter | null | undefined;
/** Words of a title: by the platform's word segmenter (which handles Chinese), else by a plain split. */
export function titleWords(title: string): string[] {
  if (segmenter === undefined) segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;
  const raw = segmenter ? [...segmenter.segment(title)].filter((s) => s.isWordLike).map((s) => s.segment) : title.split(/[^\p{L}\p{N}]+/u);
  const out: string[] = [];
  for (const w of raw) {
    const term = w.toLowerCase();
    const cjk = /[㐀-鿿]/.test(term);
    if (term.length < (cjk ? 2 : 3) || /^\d+$/.test(term) || STOP.has(term)) continue;
    out.push(term);
  }
  return out;
}

export function overview(conversations: Conversation[], topicLimit = 16): Overview {
  const bySource = zeroCounts();
  const days: Record<string, number> = {};
  const terms = new Map<string, number>();
  let messages = 0;
  for (const c of conversations) {
    bySource[c.source]++;
    messages += c.messages.length;
    const seen = new Set<string>();
    for (const m of c.messages) if (m.ts) seen.add(dayKey(m.ts));
    if (seen.size === 0) for (const t of [c.createdAt, c.updatedAt]) if (t) seen.add(dayKey(t));
    for (const d of seen) days[d] = (days[d] ?? 0) + 1;
    for (const w of new Set(titleWords(c.title))) terms.set(w, (terms.get(w) ?? 0) + 1);
  }
  let busiest: Overview["busiest"] = null;
  for (const [day, count] of Object.entries(days)) if (!busiest || count > busiest.count || (count === busiest.count && day > busiest.day)) busiest = { day, count };
  const topics = [...terms]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, topicLimit)
    .map(([term, count]) => ({ term, count }));
  return { conversations: conversations.length, messages, bySource, days, activeDays: Object.keys(days).length, busiest, topics };
}

/**
 * The last `weeks` weeks as columns of seven days (Sunday first), ending with the week that contains `now`.
 * `level` is 0 for an empty day and 1–4 by share of the busiest day shown.
 */
export function heatmap(days: Record<string, number>, now: number, weeks = 26): { day: string; count: number; level: number; future: boolean }[][] {
  const end = new Date(now);
  end.setHours(12, 0, 0, 0);
  const start = new Date(end);
  start.setDate(end.getDate() - end.getDay() - 7 * (weeks - 1));
  const cols: { day: string; count: number; level: number; future: boolean }[][] = [];
  let max = 0;
  for (let w = 0; w < weeks; w++) {
    const col = [];
    for (let d = 0; d < 7; d++) {
      const at = new Date(start);
      at.setDate(start.getDate() + w * 7 + d);
      const day = dayKey(at.getTime());
      const count = days[day] ?? 0;
      max = Math.max(max, count);
      col.push({ day, count, level: 0, future: at.getTime() > end.getTime() });
    }
    cols.push(col);
  }
  for (const col of cols) for (const cell of col) cell.level = cell.count === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil((4 * cell.count) / max)));
  return cols;
}
