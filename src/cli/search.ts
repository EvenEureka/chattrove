/**
 * chattrove search: finds a past Claude Code or Codex session from the
 * terminal, on the machine where the sessions live. Nothing to import.
 */
import { buildIndex, search } from "../core/search.ts";
import { type Conversation, SOURCE_LABEL } from "../core/types.ts";
import { defaultLibrary, everything, type EverythingOptions } from "./library.ts";
import { defaultCache, defaultDirs, SESSION_FLAGS, sessionFlag } from "./sessions.ts";

export interface TerminalHit {
  source: string;
  id: string;
  title: string;
  updatedAt: number;
  project?: string;
  snippet?: string;
  resume: string;
}

export const resumeCommand = (c: Conversation) => (c.source === "codex" ? `codex resume ${c.nativeId}` : `claude --resume ${c.nativeId}`);
/** How to get back to a conversation: its web address, or the command that resumes a coding session. */
export const wayBack = (c: Conversation) => c.url ?? resumeCommand(c);

export async function searchSessions(query: string, options: EverythingOptions, limit = 10): Promise<TerminalHit[]> {
  const all = await everything(options);
  return search(buildIndex(all), query, { limit }).map((r) => {
    const c = r.conversation;
    const hit: TerminalHit = { source: c.source, id: c.nativeId, title: c.title, updatedAt: c.updatedAt, resume: wayBack(c) };
    if (c.project) hit.project = c.project;
    if (r.snippet) hit.snippet = mark(r.snippet.text, r.snippet.highlights, false);
    return hit;
  });
}

function mark(text: string, ranges: [number, number][], color: boolean): string {
  let out = "";
  let at = 0;
  for (const [a, b] of ranges) {
    out += text.slice(at, a) + (color ? `\x1b[1;33m${text.slice(a, b)}\x1b[0m` : text.slice(a, b));
    at = b;
  }
  return (out + text.slice(at)).replace(/\s+/g, " ").trim();
}

export async function searchMain(argv: string[]): Promise<void> {
  const o: EverythingOptions = { ...defaultDirs(), cache: defaultCache(), library: defaultLibrary() };
  const words: string[] = [];
  let limit = 10;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "-n") limit = Number(next());
    else if (a === "--json") json = true;
    else if (a === "--library") o.library = next();
    else if (a === "--no-library") o.library = undefined;
    else if (a === "-h" || a === "--help") return console.log(`Usage: chattrove search WORDS… [-n COUNT] [--json] [--library FILE] [--no-library]\n    ${SESSION_FLAGS}`);
    else if (a.startsWith("--") && sessionFlag(o, a, next)) continue;
    else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else words.push(a);
  }
  if (words.length === 0) throw new Error("say what to search for: chattrove search WORDS…");
  const all = await everything(o);
  const results = search(buildIndex(all), words.join(" "), { limit });
  if (json) {
    console.log(JSON.stringify(results.map((r) => ({ source: r.conversation.source, id: r.conversation.nativeId, title: r.conversation.title, updatedAt: r.conversation.updatedAt, project: r.conversation.project, resume: wayBack(r.conversation) })), null, 2));
    return;
  }
  const color = process.stdout.isTTY === true;
  const dim = (s: string) => (color ? `\x1b[2m${s}\x1b[0m` : s);
  const bold = (s: string) => (color ? `\x1b[1m${s}\x1b[0m` : s);
  if (results.length === 0) return console.log(`No conversation matches (${all.length} searched).`);
  for (const r of results) {
    const c = r.conversation;
    console.log(`${bold(c.title || "(untitled)")}  ${dim(`${SOURCE_LABEL[c.source]} · ${new Date(c.updatedAt).toISOString().slice(0, 10)}${c.project ? " · " + c.project : ""}`)}`);
    if (r.snippet) console.log(`  ${mark(r.snippet.text, r.snippet.highlights, color)}`);
    console.log(`  ${dim(c.url ? "→" : "$")} ${wayBack(c)}\n`);
  }
  console.log(dim(`${results.length} shown of ${all.length} conversations searched.`));
}
