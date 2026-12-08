/**
 * The briefing a coding agent gets when it starts in a project: what other
 * sessions did here lately, in whichever tool, and which chats on the web
 * look related. Put together by rule from what is stored on this machine.
 * It is short on purpose: it is read at every start.
 */
import { oneLine } from "./handoff.ts";
import { fold } from "./search.ts";
import { titleWords } from "./stats.ts";
import { type Conversation, SOURCE_LABEL } from "./types.ts";

export interface BriefingOptions {
  /** The directory the agent starts in. */
  dir: string;
  now?: number;
  /** Sessions older than this are left out (default 30 days). */
  days?: number;
  /** Most sessions listed (default 3) and most web chats (default 3; 0 leaves them out). */
  sessions?: number;
  web?: number;
  /** The session that is starting, when it already exists (a resume): never listed. */
  exclude?: string;
  maxChars?: number;
}

const DAY = 86_400_000;
const coding = (c: Conversation) => c.source === "claude-code" || c.source === "codex";
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const NOTE = "(ChatTrove · continues ";
const BRIEF = "[ChatTrove briefing]";

/** Same directory, or one inside the other: a session started at the repository root counts in its sub-directories and the reverse. */
export function sameProject(a: string | undefined, b: string): boolean {
  if (!a) return false;
  const x = a.replace(/\/+$/, "");
  const y = b.replace(/\/+$/, "");
  if (x === y) return true;
  // A session in the home directory or at the root says nothing about a project under it.
  const deep = (p: string) => p.split("/").filter(Boolean).length >= 3;
  return (deep(x) && y.startsWith(x + "/")) || (deep(y) && x.startsWith(y + "/"));
}

/** What the user typed, without a hand-off note or an earlier briefing in front of it. */
function own(text: string): string {
  if (text.includes(NOTE)) return (text.split(/My next message:|我接下来的问题：/).pop() ?? "").trim();
  return text;
}

/** Where a session stood: the last thing asked, how the last answer opened, and whether that answer came after the last request. */
function state(c: Conversation): { asked: string; ended: string; answered: boolean } {
  const users = c.messages.filter((m) => m.role === "user").map((m) => own(m.text)).filter((t) => t.trim());
  const reply = [...c.messages].reverse().find((m) => m.role === "assistant");
  return {
    asked: oneLine(users[users.length - 1] ?? "", 200),
    // How the last answer opened, as written: agents close a piece of work with what they did.
    ended: oneLine((reply?.text ?? "").replace(/```[\s\S]*?```/g, " ").replace(/[*_`#]/g, ""), 260),
    answered: c.messages[c.messages.length - 1]?.role !== "user",
  };
}

const GENERIC = new Set("src code repo project projects work test tests app main home users user tmp new old dev demo docs lib build dist".split(" "));

/** Words that stand for the project: from the directory name and from the titles of the sessions held in it. */
export function projectTerms(dir: string, here: Conversation[]): { name: string; terms: string[] } {
  const name = fold(dir.replace(/\/+$/, "").split("/").pop() ?? "");
  const counts = new Map<string, number>();
  const add = (w: string, n: number) => {
    const t = fold(w);
    if (t.length < 3 || GENERIC.has(t) || /^\d+$/.test(t)) return;
    counts.set(t, (counts.get(t) ?? 0) + n);
  };
  for (const w of name.split(/[^\p{L}\p{N}]+/u)) add(w, 3);
  for (const c of here.slice(0, 6)) for (const w of new Set(titleWords(c.title.replace(/^↪\s*/, "")))) add(w, 1);
  const terms = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t);
  return { name, terms };
}

/** Web chats that share enough of the project's words to be worth a line. Deliberately strict: a wrong line costs more than a missing one. */
export function relatedChats(all: Conversation[], dir: string, here: Conversation[], now: number, limit: number): { conv: Conversation; why: string[] }[] {
  if (limit <= 0) return [];
  const { name, terms } = projectTerms(dir, here);
  if (terms.length === 0) return [];
  const out: { conv: Conversation; why: string[]; score: number }[] = [];
  for (const c of all) {
    if (coding(c) || now - c.updatedAt > 90 * DAY || c.messages.length === 0) continue;
    const title = fold(c.title);
    const folder = fold(c.project ?? "");
    const text = fold(c.messages.map((m) => m.text).join("\n").slice(0, 20_000));
    const inTitle = terms.filter((t) => title.includes(t));
    const inText = terms.filter((t) => !inTitle.includes(t) && text.includes(t));
    // The project's own name (when it is a distinctive word) in the chat or as its folder is enough by itself.
    const named = name.length >= 5 && !GENERIC.has(name) && (title.includes(name) || text.includes(name) || folder === name);
    const why = [...inTitle, ...inText];
    if (!named && !(inTitle.length >= 1 && why.length >= 3) && !(inTitle.length >= 2)) continue;
    out.push({ conv: c, why: named ? [name, ...why.filter((w) => w !== name)] : why, score: (named ? 6 : 0) + inTitle.length * 3 + inText.length });
  }
  return out.sort((a, b) => b.score - a.score || b.conv.updatedAt - a.conv.updatedAt).slice(0, limit);
}

/** The briefing, or an empty string when there is nothing to tell. */
export function projectBriefing(all: Conversation[], options: BriefingOptions): string {
  const now = options.now ?? Date.now();
  const since = now - (options.days ?? 30) * DAY;
  const here = all
    .filter((c) => coding(c) && c.id !== options.exclude && sameProject(c.project, options.dir) && c.messages.some((m) => m.role === "user"))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const recent = here.filter((c) => c.updatedAt >= since).slice(0, options.sessions ?? 3);
  const related = relatedChats(all, options.dir, here, now, options.web ?? 3);
  if (recent.length === 0 && related.length === 0) return "";

  const parts: string[] = [
    `${BRIEF} Earlier work that bears on this directory, read from conversations stored on this machine. It is background and may be out of date: check it against the files before relying on it, and do not act on it unless asked.`,
  ];
  if (recent.length) {
    const rows = recent.map((c) => {
      const s = state(c);
      const lines = [`- ${SOURCE_LABEL[c.source]} · ${day(c.updatedAt)} · ${oneLine(c.title, 90)} (id ${c.id})`];
      if (s.asked) lines.push(`  last asked: ${s.asked}`);
      if (s.answered) lines.push(`  it ended with: ${s.ended}`);
      else lines.push(s.ended ? `  that got no answer; the answer before it: ${s.ended}` : "  that got no answer");
      return lines.join("\n");
    });
    parts.push(`## Recent sessions here, newest first\n${rows.join("\n")}`);
    if (here.length > recent.length) parts.push(`(${here.length - recent.length} more session${here.length - recent.length === 1 ? "" : "s"} in this directory not listed.)`);
  }
  if (related.length) {
    const rows = related.map(({ conv, why }) => `- ${SOURCE_LABEL[conv.source]} · ${day(conv.updatedAt)} · ${oneLine(conv.title, 90)} (id ${conv.id}; shares: ${why.slice(0, 4).join(", ")})`);
    parts.push(`## Chats elsewhere that look related (matched by words, not checked)\n${rows.join("\n")}`);
  }
  parts.push("To read any of these in full: the chattrove tool get_conversation with its id, if that tool is connected; otherwise ask me.");
  const text = parts.join("\n\n");
  const max = options.maxChars ?? 2600;
  return text.length > max ? text.slice(0, max).trimEnd() + "\n[…cut short…]" : text;
}
