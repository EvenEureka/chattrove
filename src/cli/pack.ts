/**
 * chattrove pack: reads local Claude Code and Codex sessions and writes one
 * bundle file that the browser extension imports.
 */
import { createWriteStream } from "node:fs";
import { createGzip } from "node:zlib";
import { bundleHeader } from "../core/importer.ts";
import { defaultCache, defaultDirs, emptySummary, SESSION_FLAGS, sessionFlag, type SessionOptions, sessions, type SessionSummary } from "./sessions.ts";

export interface PackOptions extends SessionOptions {
  out: string;
}
export type PackSummary = SessionSummary;

export async function pack(options: PackOptions): Promise<PackSummary> {
  const summary = emptySummary();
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
  for await (const { conv } of sessions(options, summary)) await write(JSON.stringify(conv));
  sink.end();
  await done;
  return summary;
}

export async function packMain(argv: string[]): Promise<void> {
  const o: PackOptions = { out: "chattrove-bundle.ndjson.gz", ...defaultDirs(), cache: defaultCache(), log: (l) => console.error(l) };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--out") o.out = next();
    else if (a === "-h" || a === "--help") return console.log(`Usage: chattrove pack [--out FILE] [--limit N]\n    ${SESSION_FLAGS}`);
    else if (!sessionFlag(o, a, next)) throw new Error(`unknown option ${a}`);
  }
  const s = await pack(o);
  const left: string[] = [];
  if (s.skippedSubagents) left.push(`${s.skippedSubagents} subagent sessions (--include-subagents)`);
  if (s.skippedAutomated) left.push(`${s.skippedAutomated} scripted sessions (--include-automated)`);
  console.log(
    `Wrote ${o.out}: ${s.claudeCode} Claude Code + ${s.codex} Codex conversations, ${s.messages} messages` +
      (left.length ? `\nLeft out, not typed by you: ${left.join(", ")}` : ""),
  );
}
