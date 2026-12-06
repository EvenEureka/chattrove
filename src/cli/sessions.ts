import { createReadStream, existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { ClaudeCodeParser } from "../core/parsers/claudeCode.ts";
import { CodexParser } from "../core/parsers/codex.ts";
import type { Conversation } from "../core/types.ts";

/** Which local coding sessions to read; shared by `pack`, `search` and `serve`. */
export interface SessionOptions {
  claudeDir?: string;
  codexDir?: string;
  /** Skip session files last modified before this time (ms). */
  since?: number;
  includeSubagents?: boolean;
  /** Keep sessions started by scripts (`codex exec`, `claude -p`). */
  includeAutomated?: boolean;
  /** Stop after this many conversations per source (for trying it out). */
  limit?: number;
  /** File that remembers parsed sessions, so only new or changed files are read again. */
  cache?: string;
  log?: (line: string) => void;
}

export interface SessionSummary {
  claudeCode: number;
  codex: number;
  skippedSubagents: number;
  skippedAutomated: number;
  messages: number;
  /** Session files parsed this time (the rest came from the cache). */
  parsed: number;
}

export const defaultDirs = () => ({
  claudeDir: join(homedir(), ".claude", "projects"),
  codexDir: join(homedir(), ".codex", "sessions"),
});
export const defaultCache = () => join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "chattrove", "sessions-v1.ndjson");

/** Lines whose JSON would be larger than this are attachments or tool dumps; they hold no typed text worth parsing. */
const MAX_LINE_CHARS = 64 * 1024 * 1024;

async function* jsonlFiles(dir: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* jsonlFiles(p);
    else if (e.isFile() && e.name.endsWith(".jsonl")) yield p;
  }
}

async function parseFile(path: string, parser: { push(line: unknown): void; finish(): Conversation | null }): Promise<Conversation | null> {
  const rl = createInterface({ input: createReadStream(path, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line || line.length > MAX_LINE_CHARS) continue;
    try {
      parser.push(JSON.parse(line));
    } catch {
      // partial or corrupt line
    }
  }
  return parser.finish();
}

/** One remembered file. `conv` is kept only for sessions a person typed; the others are remembered by kind. */
interface Cached {
  path: string;
  mtimeMs: number;
  size: number;
  kind: "kept" | "subagent" | "automated" | "empty";
  conv?: Conversation;
}

async function loadCache(file: string | undefined): Promise<Map<string, Cached>> {
  const map = new Map<string, Cached>();
  if (!file || !existsSync(file)) return map;
  try {
    for (const line of (await readFile(file, "utf8")).split("\n")) {
      if (!line) continue;
      const c = JSON.parse(line) as Cached;
      map.set(c.path, c);
    }
  } catch {
    map.clear(); // a damaged cache is rebuilt
  }
  return map;
}

/**
 * Yields every local session that passes the filters, with the time its file
 * last changed. Fills `summary` as it goes.
 */
export async function* sessions(options: SessionOptions, summary: SessionSummary): AsyncGenerator<{ conv: Conversation; mtimeMs: number }> {
  const log = options.log ?? (() => {});
  const cache = await loadCache(options.cache);
  const next = new Map<string, Cached>();
  let dirty = false;
  const sources: { dir: string | undefined; key: "claudeCode" | "codex"; make: (id: string) => ClaudeCodeParser | CodexParser }[] = [
    { dir: options.claudeDir, key: "claudeCode", make: (id) => new ClaudeCodeParser(id) },
    { dir: options.codexDir, key: "codex", make: (id) => new CodexParser(id) },
  ];
  for (const src of sources) {
    if (!src.dir || !existsSync(src.dir)) continue;
    for await (const path of jsonlFiles(src.dir)) {
      if (options.limit && summary[src.key] >= options.limit) break;
      const st = await stat(path);
      const old = cache.get(path);
      let entry: Cached;
      const wanted = (k: Cached["kind"]) => (k === "subagent" && options.includeSubagents) || (k === "automated" && options.includeAutomated);
      if (old && old.mtimeMs === st.mtimeMs && old.size === st.size && !(wanted(old.kind) && !old.conv)) {
        entry = old;
      } else if (options.since && st.mtimeMs < options.since && !old) {
        continue; // too old to matter, and never parsed: leave it unread
      } else {
        const conv = await parseFile(path, src.make(basename(path, ".jsonl")));
        summary.parsed++;
        if (summary.parsed % 50 === 0) log(`  ${summary.parsed} session files read`);
        const kind: Cached["kind"] = !conv ? "empty" : conv.subagent ? "subagent" : conv.automated ? "automated" : "kept";
        entry = { path, mtimeMs: st.mtimeMs, size: st.size, kind };
        if (conv && (kind === "kept" || wanted(kind))) entry.conv = conv;
        dirty = true;
      }
      // Sessions not typed by a person are remembered by kind only, which keeps the cache small.
      next.set(path, entry.kind === "kept" ? entry : { path, mtimeMs: entry.mtimeMs, size: entry.size, kind: entry.kind });
      if (options.since && st.mtimeMs < options.since) continue;
      if (entry.kind === "empty") continue;
      if (entry.kind === "subagent" && !options.includeSubagents) {
        summary.skippedSubagents++;
        continue;
      }
      if (entry.kind === "automated" && !options.includeAutomated) {
        summary.skippedAutomated++;
        continue;
      }
      if (!entry.conv) continue;
      summary[src.key]++;
      summary.messages += entry.conv.messages.length;
      yield { conv: entry.conv, mtimeMs: st.mtimeMs };
    }
  }
  if (options.cache && (dirty || next.size !== cache.size) && !options.limit) {
    // Files outside the directories read this time stay remembered.
    for (const [p, c] of cache) if (!next.has(p) && existsSync(p)) next.set(p, c);
    await mkdir(dirname(options.cache), { recursive: true });
    const tmp = `${options.cache}.${process.pid}.tmp`;
    await writeFile(tmp, [...next.values()].map((c) => JSON.stringify(c)).join("\n") + "\n", { mode: 0o600 });
    await rename(tmp, options.cache);
  }
}

export const emptySummary = (): SessionSummary => ({ claudeCode: 0, codex: 0, skippedSubagents: 0, skippedAutomated: 0, messages: 0, parsed: 0 });

/** Reads the options every command shares; returns false when `a` is not one of them. */
export function sessionFlag(o: SessionOptions, a: string, next: () => string): boolean {
  if (a === "--claude-dir") o.claudeDir = next();
  else if (a === "--codex-dir") o.codexDir = next();
  else if (a === "--no-claude") o.claudeDir = undefined;
  else if (a === "--no-codex") o.codexDir = undefined;
  else if (a === "--include-subagents") o.includeSubagents = true;
  else if (a === "--include-automated") o.includeAutomated = true;
  else if (a === "--no-cache") o.cache = undefined;
  else if (a === "--limit") o.limit = Number(next());
  else if (a === "--since") {
    const t = Date.parse(next());
    if (Number.isNaN(t)) throw new Error("--since expects a date such as 2026-01-31");
    o.since = t;
  } else return false;
  return true;
}

export const SESSION_FLAGS = "[--since YYYY-MM-DD] [--claude-dir DIR] [--codex-dir DIR] [--no-claude] [--no-codex]\n    [--include-subagents] [--include-automated] [--no-cache]";
