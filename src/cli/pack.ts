#!/usr/bin/env node
/**
 * chattrove pack: reads local Claude Code and Codex sessions and writes one
 * bundle file that the browser extension imports.
 *
 *   node src/cli/pack.ts [--out FILE] [--since YYYY-MM-DD] [--claude-dir DIR]
 *                        [--codex-dir DIR] [--include-subagents] [--limit N]
 */
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { createGzip } from "node:zlib";
import { bundleHeader } from "../core/importer.ts";
import { ClaudeCodeParser } from "../core/parsers/claudeCode.ts";
import { CodexParser } from "../core/parsers/codex.ts";
import type { Conversation } from "../core/types.ts";

export interface PackOptions {
  out: string;
  claudeDir?: string;
  codexDir?: string;
  /** Skip session files last modified before this time (ms). */
  since?: number;
  includeSubagents?: boolean;
  /** Keep sessions started by scripts (`codex exec`, `claude -p`). */
  includeAutomated?: boolean;
  /** Stop after this many conversations per source (for trying it out). */
  limit?: number;
  log?: (line: string) => void;
}

export interface PackSummary {
  claudeCode: number;
  codex: number;
  skippedSubagents: number;
  skippedAutomated: number;
  messages: number;
}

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

export async function pack(options: PackOptions): Promise<PackSummary> {
  const log = options.log ?? (() => {});
  const summary: PackSummary = { claudeCode: 0, codex: 0, skippedSubagents: 0, skippedAutomated: 0, messages: 0 };
  const gzip = options.out.endsWith(".gz");
  const file = createWriteStream(options.out);
  const sink = gzip ? createGzip() : file;
  if (gzip) (sink as ReturnType<typeof createGzip>).pipe(file);
  const done = new Promise<void>((resolve, reject) => {
    file.on("finish", resolve);
    file.on("error", reject);
  });
  const write = (s: string) =>
    new Promise<void>((resolve) => {
      if (sink.write(s + "\n")) resolve();
      else sink.once("drain", resolve);
    });

  await write(bundleHeader());

  const sources: { dir: string | undefined; key: "claudeCode" | "codex"; make: (id: string) => ClaudeCodeParser | CodexParser }[] = [
    { dir: options.claudeDir, key: "claudeCode", make: (id) => new ClaudeCodeParser(id) },
    { dir: options.codexDir, key: "codex", make: (id) => new CodexParser(id) },
  ];

  for (const src of sources) {
    if (!src.dir || !existsSync(src.dir)) continue;
    let seen = 0;
    for await (const path of jsonlFiles(src.dir)) {
      if (options.limit && summary[src.key] >= options.limit) break;
      if (options.since) {
        const s = await stat(path);
        if (s.mtimeMs < options.since) continue;
      }
      const conv = await parseFile(path, src.make(basename(path, ".jsonl")));
      seen++;
      if (seen % 50 === 0) log(`  ${src.key}: ${seen} files read`);
      if (!conv) continue;
      if (conv.subagent && !options.includeSubagents) {
        summary.skippedSubagents++;
        continue;
      }
      if (conv.automated && !options.includeAutomated) {
        summary.skippedAutomated++;
        continue;
      }
      await write(JSON.stringify(conv));
      summary[src.key]++;
      summary.messages += conv.messages.length;
    }
  }

  sink.end();
  await done;
  return summary;
}

function parseArgs(argv: string[]): PackOptions {
  const o: PackOptions = {
    out: "chattrove-bundle.ndjson.gz",
    claudeDir: join(homedir(), ".claude", "projects"),
    codexDir: join(homedir(), ".codex", "sessions"),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--out") o.out = next();
    else if (a === "--claude-dir") o.claudeDir = next();
    else if (a === "--codex-dir") o.codexDir = next();
    else if (a === "--no-claude") o.claudeDir = undefined;
    else if (a === "--no-codex") o.codexDir = undefined;
    else if (a === "--include-subagents") o.includeSubagents = true;
    else if (a === "--include-automated") o.includeAutomated = true;
    else if (a === "--limit") o.limit = Number(next());
    else if (a === "--since") {
      const t = Date.parse(next());
      if (Number.isNaN(t)) throw new Error("--since expects a date such as 2026-01-31");
      o.since = t;
    } else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: chattrove pack [--out FILE] [--since YYYY-MM-DD] [--claude-dir DIR] [--codex-dir DIR]\n" +
          "                      [--no-claude] [--no-codex] [--include-subagents] [--include-automated] [--limit N]",
      );
      process.exit(0);
    } else throw new Error(`unknown option ${a}`);
  }
  return o;
}

if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) {
  try {
    const options = parseArgs(process.argv.slice(2));
    options.log = (l) => console.error(l);
    const s = await pack(options);
    const left: string[] = [];
    if (s.skippedSubagents) left.push(`${s.skippedSubagents} subagent sessions (--include-subagents)`);
    if (s.skippedAutomated) left.push(`${s.skippedAutomated} scripted sessions (--include-automated)`);
    console.log(
      `Wrote ${options.out}: ${s.claudeCode} Claude Code + ${s.codex} Codex conversations, ${s.messages} messages` +
        (left.length ? `\nLeft out, not typed by you: ${left.join(", ")}` : ""),
    );
  } catch (e) {
    console.error(String(e instanceof Error ? e.message : e));
    process.exit(1);
  }
}
