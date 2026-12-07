/**
 * chattrove continue: carry a conversation on in another tool. It writes a
 * hand-off note (what was asked, what was asked along the way, the last
 * exchanges word for word) and either prints it or starts Codex or Claude Code
 * with it as the first message, in the directory the work was in.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { continuedFrom, handoffBrief } from "../core/handoff.ts";
import { buildIndex, search } from "../core/search.ts";
import { type Conversation, SOURCE_LABEL } from "../core/types.ts";
import { defaultLibrary, everything, type EverythingOptions } from "./library.ts";
import { defaultCache, defaultDirs, SESSION_FLAGS, sessionFlag } from "./sessions.ts";

export const AGENTS: Record<string, { bin: string; label: string }> = {
  codex: { bin: "codex", label: "Codex" },
  claude: { bin: "claude", label: "Claude Code" },
};

/** The conversation meant by what was typed: an id, the start of one, or words to search for. */
export function pick(all: Conversation[], what: string): Conversation | null {
  const exact = all.find((c) => c.id === what || c.nativeId === what);
  if (exact) return exact;
  if (/^[\w:-]{6,}$/.test(what)) {
    const starts = all.filter((c) => c.nativeId.startsWith(what) || c.id.startsWith(what));
    if (starts.length === 1) return starts[0];
  }
  return search(buildIndex(all), what, { limit: 1 })[0]?.conversation ?? null;
}

/** The most recent coding session in `dir`, leaving out the tool that is about to take over; else the most recent one anywhere. */
export function latest(all: Conversation[], dir: string, notFrom?: string): Conversation | null {
  const coding = all.filter((c) => (c.source === "claude-code" || c.source === "codex") && c.source !== notFrom).sort((a, b) => b.updatedAt - a.updatedAt);
  return coding.find((c) => c.project === dir) ?? coding[0] ?? null;
}

export function noteFor(all: Conversation[], conv: Conversation, maxChars?: number): string {
  const [prev] = continuedFrom(conv);
  return handoffBrief(conv, { tools: true, maxChars, earlier: prev ? all.find((c) => c.id === prev)?.title : undefined });
}

const USAGE = `Usage: chattrove continue (ID | WORDS… | --last) [--in codex|claude] [--max-chars N] [--library FILE] [--no-library]
    ${SESSION_FLAGS}

  ID       a conversation id from "chattrove search", or the start of one
  WORDS    otherwise the best search match is taken
  --last   the most recent coding session in this directory (from the other tool when --in is given)
  --in     start Codex or Claude Code with the note as its first message, in the directory the work was in;
           without it the note is printed, to paste or pipe wherever you like`;

export async function continueMain(argv: string[]): Promise<void> {
  const o: EverythingOptions = { ...defaultDirs(), cache: defaultCache(), library: defaultLibrary() };
  const words: string[] = [];
  let target: string | undefined;
  let last = false;
  let maxChars: number | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--in") target = next();
    else if (a === "--last") last = true;
    else if (a === "--max-chars") maxChars = Number(next());
    else if (a === "--library") o.library = next();
    else if (a === "--no-library") o.library = undefined;
    else if (a === "-h" || a === "--help") return console.log(USAGE);
    else if (a.startsWith("--")) {
      if (!sessionFlag(o, a, next)) throw new Error(`unknown option ${a}`);
    } else words.push(a);
  }
  if (target && !AGENTS[target]) throw new Error(`--in takes one of: ${Object.keys(AGENTS).join(", ")}`);
  if (!last && words.length === 0) throw new Error(USAGE);

  const all = await everything(o);
  const conv = last ? latest(all, process.cwd(), target === "claude" ? "claude-code" : target) : pick(all, words.join(" "));
  if (!conv) throw new Error(last ? "No coding session found on this machine." : `Nothing matches: ${words.join(" ")}`);
  const note = noteFor(all, conv, maxChars);
  if (!target) {
    process.stdout.write(note + "\n");
    return;
  }
  const dir = conv.project && existsSync(conv.project) ? conv.project : process.cwd();
  console.error(`Continuing “${conv.title}” (${SOURCE_LABEL[conv.source]}) in ${AGENTS[target].label}, in ${dir}`);
  await new Promise<void>((resolve, reject) => {
    const child = spawn(AGENTS[target!].bin, [note], { stdio: "inherit", cwd: dir });
    child.on("error", (e) => reject(new Error(`could not start ${AGENTS[target!].bin}: ${e.message}`)));
    child.on("exit", (code) => {
      process.exitCode = code ?? 0;
      resolve();
    });
  });
}
