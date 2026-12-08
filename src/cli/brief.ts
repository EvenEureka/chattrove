/**
 * chattrove brief: what other sessions and assistants did on the project in
 * this directory, for a coding agent to read as it starts. Run by a start
 * hook (see `chattrove hooks`), or by hand to see what the agent would get.
 */
import { projectBriefing } from "../core/briefing.ts";
import { defaultLibrary, everything, type EverythingOptions } from "./library.ts";
import { defaultCache, defaultDirs, SESSION_FLAGS, sessionFlag } from "./sessions.ts";

const USAGE = `Usage: chattrove brief [--dir DIR] [--days N] [--sessions N] [--web N] [--max-chars N] [--hook claude|codex]
    [--library FILE] [--no-library] ${SESSION_FLAGS}

  Prints a short briefing on the project in DIR (default: the current directory): the latest Claude Code and
  Codex sessions held there, where each stopped, and web chats that look related. Prints nothing when there
  is nothing to tell.

  --hook   run as a session-start hook of that tool: the directory and session are read from the hook's
           input, the answer is written the way the tool expects, and a failure never blocks the start`;

/** What a start hook passes on standard input, as far as it is used here. */
interface HookInput {
  cwd?: string;
  session_id?: string;
  source?: string;
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** The hook's answer. Both tools take the same shape: text under hookSpecificOutput.additionalContext is added to the model's context. */
export function hookOutput(text: string): string {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } });
}

export async function briefMain(argv: string[]): Promise<void> {
  const o: EverythingOptions = { ...defaultDirs(), cache: defaultCache(), library: defaultLibrary() };
  let dir = process.cwd();
  let hook: string | undefined;
  const n: { days?: number; sessions?: number; web?: number; maxChars?: number } = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--dir") dir = next();
    else if (a === "--hook") hook = next();
    else if (a === "--days") n.days = Number(next());
    else if (a === "--sessions") n.sessions = Number(next());
    else if (a === "--web") n.web = Number(next());
    else if (a === "--max-chars") n.maxChars = Number(next());
    else if (a === "--library") o.library = next();
    else if (a === "--no-library") o.library = undefined;
    else if (a === "-h" || a === "--help") return console.log(USAGE);
    else if (!sessionFlag(o, a, next)) throw new Error(`unknown option ${a}\n\n${USAGE}`);
  }
  if (hook && hook !== "claude" && hook !== "codex") throw new Error("--hook takes claude or codex");
  if (!hook) {
    const text = projectBriefing(await everything(o), { dir, ...n });
    if (text) process.stdout.write(text + "\n");
    return;
  }
  // As a hook: say nothing rather than fail, so a problem here never keeps the agent from starting.
  try {
    let input: HookInput = {};
    try {
      input = JSON.parse(await readStdin()) as HookInput;
    } catch {
      /* no input, or not JSON: the current directory stands */
    }
    // A briefing belongs at the start of a session, not after /clear or a compaction, where the work is already under way.
    if (input.source && input.source !== "startup") return;
    const exclude = input.session_id ? `${hook === "claude" ? "claude-code" : "codex"}:${input.session_id}` : undefined;
    const text = projectBriefing(await everything(o), { dir: input.cwd || dir, exclude, ...n });
    if (text) process.stdout.write(hookOutput(text) + "\n");
  } catch {
    /* silent by design */
  }
}
