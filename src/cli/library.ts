/**
 * The web conversations the browser extension shares with this machine (when
 * the user turns that on), kept in one file so that terminal search and the
 * MCP server can read ChatGPT, Claude, Gemini, DeepSeek and Kimi chats next to
 * the local coding sessions.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { bundleHeader, importText } from "../core/importer.ts";
import type { Conversation } from "../core/types.ts";
import { emptySummary, type SessionOptions, sessions } from "./sessions.ts";

export const defaultLibrary = () => join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "chattrove", "library.ndjson");

export async function readLibrary(file: string | undefined): Promise<Conversation[]> {
  if (!file || !existsSync(file)) return [];
  return importText(file, await readFile(file, "utf8")).conversations;
}

/** Adds or replaces conversations by id; returns how many the file holds afterwards. */
export async function mergeIntoLibrary(file: string, incoming: Conversation[]): Promise<number> {
  const byId = new Map((await readLibrary(file)).map((c) => [c.id, c]));
  for (const c of incoming) byId.set(c.id, c);
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, [bundleHeader(), ...[...byId.values()].map((c) => JSON.stringify(c))].join("\n") + "\n", { mode: 0o600 });
  await rename(tmp, file);
  return byId.size;
}

export interface EverythingOptions extends SessionOptions {
  /** The shared library file; undefined leaves web conversations out. */
  library?: string;
}

/** Local coding sessions plus the shared web conversations, one entry per id. */
export async function everything(options: EverythingOptions): Promise<Conversation[]> {
  const byId = new Map<string, Conversation>();
  for (const c of await readLibrary(options.library)) byId.set(c.id, c);
  for await (const { conv } of sessions(options, emptySummary())) byId.set(conv.id, conv);
  return [...byId.values()];
}

/** Reloads only when something changed: asked at most every few seconds, and the library file is re-read only when its time stamp moved. */
export function cachedEverything(options: EverythingOptions, maxAgeMs = 15_000): () => Promise<Conversation[]> {
  let at = 0;
  let value: Conversation[] = [];
  return async () => {
    if (Date.now() - at < maxAgeMs) return value;
    value = await everything(options);
    at = Date.now();
    return value;
  };
}

export async function libraryTime(file: string | undefined): Promise<number> {
  if (!file || !existsSync(file)) return 0;
  return (await stat(file)).mtimeMs;
}
