/**
 * chattrove hooks: installs the session-start hook that hands a coding agent
 * the project briefing (`chattrove brief`) as it starts. Claude Code and Codex
 * take the same hook shape; each keeps it in its own file.
 */
import { existsSync, realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Tool = "claude" | "codex";
export const TOOLS: Record<Tool, { label: string; file: () => string }> = {
  claude: { label: "Claude Code", file: () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json") },
  codex: { label: "Codex", file: () => join(process.env.CODEX_HOME || join(homedir(), ".codex"), "hooks.json") },
};

/** What marks a hook entry as ours, whatever path it was installed from. */
const OURS = /\bbrief --hook (claude|codex)\b/;

interface Handler {
  type?: string;
  command?: string;
  [k: string]: unknown;
}
interface Group {
  matcher?: string;
  hooks?: Handler[];
  [k: string]: unknown;
}
type Settings = { hooks?: Record<string, Group[]>; [k: string]: unknown };

const isOurs = (g: Group) => (g.hooks ?? []).some((h) => typeof h.command === "string" && OURS.test(h.command));

/** The settings with our start hook taken out; everything else is left as it was. */
export function withoutHook(settings: Settings): Settings {
  const groups = settings.hooks?.SessionStart;
  if (!groups) return settings;
  const kept = groups.filter((g) => !isOurs(g));
  const hooks = { ...settings.hooks };
  if (kept.length) hooks.SessionStart = kept;
  else delete hooks.SessionStart;
  const out = { ...settings };
  if (Object.keys(hooks).length) out.hooks = hooks;
  else delete out.hooks;
  return out;
}

/** The settings with our start hook in, replacing an earlier copy of it. */
export function withHook(settings: Settings, tool: Tool, command: string): Settings {
  const base = withoutHook(settings);
  const handler: Handler = { type: "command", command, timeout: 20 };
  if (tool === "codex") handler.statusMessage = "ChatTrove: earlier work on this project";
  // "startup" only: a briefing belongs at the start, not after /clear or a compaction.
  const group: Group = { matcher: "startup", hooks: [handler] };
  return { ...base, hooks: { ...(base.hooks ?? {}), SessionStart: [...(base.hooks?.SessionStart ?? []), group] } };
}

export const installed = (settings: Settings): string | undefined =>
  (settings.hooks?.SessionStart ?? []).flatMap((g) => g.hooks ?? []).find((h) => typeof h.command === "string" && OURS.test(h.command))?.command;

const quote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** The command the hook runs: this very program, by absolute path, so it works whatever PATH the agent starts with. */
export function hookCommand(tool: Tool, extra: string[] = []): string {
  const script = realpathSync(process.argv[1]);
  return [quote(process.execPath), quote(script), "brief", "--hook", tool, ...extra.map(quote)].join(" ");
}

async function load(file: string): Promise<Settings> {
  if (!existsSync(file)) return {};
  const text = await readFile(file, "utf8");
  if (!text.trim()) return {};
  try {
    const v = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Settings;
  } catch {
    /* falls through */
  }
  throw new Error(`${file} is not a JSON object; left untouched. Fix it or add the hook by hand (see the README).`);
}

async function save(file: string, settings: Settings): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(settings, null, 2) + "\n");
}

const USAGE = `Usage: chattrove hooks (install | remove | status) [--claude] [--codex] [--no-web] [--days N]

  install   make Claude Code and Codex start each session with the project briefing (chattrove brief)
  remove    take the hook out again
  status    say where it is installed

  --claude, --codex   only that tool (default: both)
  --no-web            leave web chats out of the briefing
  --days N            how far back sessions count (default 30)

  The hook is one entry in ${"~/.claude/settings.json"} and in ${"~/.codex/hooks.json"}; nothing else in those files is changed.
  Codex asks you to review a new hook before it runs it: open Codex and type /hooks once.`;

export async function hooksMain(argv: string[]): Promise<void> {
  const [action, ...rest] = argv;
  if (!action || action === "-h" || action === "--help") return console.log(USAGE);
  if (!["install", "remove", "status"].includes(action)) throw new Error(USAGE);
  const tools: Tool[] = [];
  const extra: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--claude") tools.push("claude");
    else if (a === "--codex") tools.push("codex");
    else if (a === "--no-web") extra.push("--web", "0");
    else if (a === "--days") {
      const v = rest[++i];
      if (!v || !(Number(v) > 0)) throw new Error("--days needs a number");
      extra.push("--days", v);
    } else throw new Error(`unknown option ${a}\n\n${USAGE}`);
  }
  for (const tool of tools.length ? tools : (["claude", "codex"] as Tool[])) {
    const { label, file } = TOOLS[tool];
    const path = file();
    const settings = await load(path);
    if (action === "status") {
      const cmd = installed(settings);
      console.log(cmd ? `${label}: installed in ${path}\n  ${cmd}` : `${label}: not installed`);
    } else if (action === "install") {
      await save(path, withHook(settings, tool, hookCommand(tool, extra)));
      console.log(`${label}: start hook written to ${path}`);
      if (tool === "codex") console.log("  Codex runs a new hook only after you review it: open Codex and type /hooks once.");
    } else if (installed(settings)) {
      await save(path, withoutHook(settings));
      console.log(`${label}: start hook removed from ${path}`);
    } else console.log(`${label}: not installed`);
  }
}
