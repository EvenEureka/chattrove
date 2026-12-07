/**
 * chattrove mcp: a Model Context Protocol server on stdin/stdout. It lets an
 * AI tool (Claude Code, Cursor, Codex, …) search the user's past conversations
 * across every assistant and read one in full. It only reads local files.
 */
import { createInterface } from "node:readline";
import { buildIndex, search } from "../core/search.ts";
import { type Conversation, type Source, SOURCE_LABEL, SOURCES } from "../core/types.ts";
import { cachedEverything, defaultLibrary, type EverythingOptions } from "./library.ts";
import { continuedFrom } from "../core/handoff.ts";
import { noteFor, pick } from "./continue.ts";
import { resumeCommand } from "./search.ts";
import { defaultCache, defaultDirs, SESSION_FLAGS, sessionFlag } from "./sessions.ts";

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const TOOLS = [
  {
    name: "search_conversations",
    description:
      "Search the user's past conversations with AI assistants (ChatGPT, Claude, Gemini, DeepSeek, Kimi, Claude Code, Codex). " +
      "Use it when the user refers to something they discussed with an AI before. Every word of the query must occur in the conversation; " +
      'put an exact phrase in "double quotes". Returns the best matches with a snippet and an id for get_conversation.',
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words that occur in the conversation." },
        sources: { type: "array", items: { type: "string", enum: SOURCES }, description: "Only these assistants. Default: all." },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "How many matches to return. Default 10." },
      },
      required: ["query"],
    },
  },
  {
    name: "get_conversation",
    description: "Read one past conversation in full, by the id that search_conversations or list_recent_conversations returned.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: 'Conversation id, such as "chatgpt:…" or "claude-code:…".' },
        max_chars: { type: "integer", minimum: 1000, description: "Upper bound on the text returned. Default 20000; the middle is left out when it is longer." },
      },
      required: ["id"],
    },
  },
  {
    name: "get_handoff",
    description:
      "Get a hand-off note for one past conversation, to carry it on here: what the user asked for at the start, what they asked for along the way, and the last exchanges word for word. " +
      "Use it when the user wants to continue, in this session, work or a discussion they had with another assistant (\"pick up where I left off with Claude\"). " +
      "Then restate what is settled and what is open before acting.",
    inputSchema: {
      type: "object",
      properties: {
        conversation: { type: "string", description: "A conversation id, or words that identify it (the best search match is used)." },
        max_chars: { type: "integer", minimum: 2000, description: "Upper bound on the note. Default 12000." },
      },
      required: ["conversation"],
    },
  },
  {
    name: "list_recent_conversations",
    description: "List the user's most recent conversations with AI assistants, newest first.",
    inputSchema: {
      type: "object",
      properties: {
        sources: { type: "array", items: { type: "string", enum: SOURCES }, description: "Only these assistants. Default: all." },
        limit: { type: "integer", minimum: 1, maximum: 100, description: "How many to return. Default 20." },
      },
    },
  },
];

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function where(c: Conversation): string {
  if (c.url) return `open: ${c.url}`;
  if (c.source === "claude-code" || c.source === "codex") return `resume: ${resumeCommand(c)}`;
  return "";
}

function headline(c: Conversation): string {
  return `[${SOURCE_LABEL[c.source]}] ${c.title || "(untitled)"} · ${day(c.updatedAt)}${c.project ? ` · ${c.project}` : ""}\n   id: ${c.id}${where(c) ? `\n   ${where(c)}` : ""}${continuedFrom(c).length ? `\n   continues: ${continuedFrom(c).join(", ")}` : ""}`;
}

function sourcesOf(v: unknown): Source[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const picked = v.filter((s): s is Source => SOURCES.includes(s as Source));
  return picked.length ? picked : undefined;
}

function fullText(c: Conversation, maxChars: number): string {
  const head = `# ${c.title || "(untitled)"}\n${SOURCE_LABEL[c.source]} · ${day(c.createdAt)} to ${day(c.updatedAt)}${c.project ? ` · ${c.project}` : ""}${where(c) ? `\n${where(c)}` : ""}\n`;
  const lines = c.messages.map((m) => `${m.role === "user" ? "User" : SOURCE_LABEL[c.source]}: ${m.text}`);
  const all = lines.join("\n\n");
  if (all.length <= maxChars) return `${head}\n${all}`;
  // Too long: keep the start and the end, where the question and the conclusion usually are.
  const half = Math.floor(maxChars / 2);
  return `${head}\n${all.slice(0, half)}\n\n[… ${all.length - 2 * half} characters in the middle left out; ask again with a larger max_chars …]\n\n${all.slice(-half)}`;
}

export type Loader = () => Promise<Conversation[]>;

/** Runs one tool; the text is what the calling model reads. */
export async function callTool(name: string, args: Record<string, unknown>, load: Loader): Promise<{ text: string; isError?: boolean }> {
  const all = await load();
  if (name === "search_conversations") {
    const query = String(args.query ?? "").trim();
    if (!query) return { text: "query is empty", isError: true };
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 10));
    const results = search(buildIndex(all), query, { limit, sources: sourcesOf(args.sources) });
    if (results.length === 0) return { text: `No conversation contains all of: ${query} (${all.length} searched). Try fewer or different words.` };
    const rows = results.map((r, i) => `${i + 1}. ${headline(r.conversation)}${r.snippet ? `\n   “${r.snippet.text.replace(/\s+/g, " ").trim()}”` : ""}`);
    return { text: `${results.length} of ${all.length} conversations match.\n\n${rows.join("\n\n")}` };
  }
  if (name === "get_conversation") {
    const c = all.find((x) => x.id === args.id);
    if (!c) return { text: `No conversation has the id ${String(args.id)}.`, isError: true };
    return { text: fullText(c, Math.max(1000, Number(args.max_chars) || 20_000)) };
  }
  if (name === "get_handoff") {
    const what = String(args.conversation ?? "").trim();
    if (!what) return { text: "conversation is empty", isError: true };
    const c = pick(all, what);
    if (!c) return { text: `Nothing matches: ${what}`, isError: true };
    return { text: noteFor(all, c, Math.max(2000, Number(args.max_chars) || 12_000)) };
  }
  if (name === "list_recent_conversations") {
    const sources = sourcesOf(args.sources);
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 20));
    const rows = all
      .filter((c) => !sources || sources.includes(c.source))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map((c, i) => `${i + 1}. ${headline(c)}`);
    return { text: rows.length ? rows.join("\n\n") : "The library is empty." };
  }
  return { text: `Unknown tool: ${name}`, isError: true };
}

interface Request {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: any;
}

/** Answers one JSON-RPC message; null when it needs no answer (a notification). */
export async function handle(msg: Request, load: Loader, version: string): Promise<object | null> {
  const reply = (result: object) => ({ jsonrpc: "2.0", id: msg.id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
  if (msg.id === undefined || msg.id === null) return null; // notifications/initialized and the like
  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "chattrove", version },
        instructions: "Past conversations the user had with AI assistants, stored on this machine. Search first, then read the one that matches.",
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      // Every tool only reads local files, and says so: a client can then run them without asking each time.
      return reply({ tools: TOOLS.map((t) => ({ ...t, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } })) });
    case "tools/call": {
      try {
        const out = await callTool(String(msg.params?.name), msg.params?.arguments ?? {}, load);
        return reply({ content: [{ type: "text", text: out.text }], isError: out.isError === true });
      } catch (e) {
        return reply({ content: [{ type: "text", text: `chattrove failed: ${e instanceof Error ? e.message : e}` }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

export async function mcpMain(argv: string[], version = "0.0.0"): Promise<void> {
  const o: EverythingOptions = { ...defaultDirs(), cache: defaultCache(), library: defaultLibrary() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === "--library") o.library = next();
    else if (a === "--no-library") o.library = undefined;
    else if (a === "-h" || a === "--help") return console.log(`Usage: chattrove mcp [--library FILE] [--no-library]\n    ${SESSION_FLAGS}\n\nSpeaks the Model Context Protocol on stdin/stdout; meant to be started by an AI tool.`);
    else if (!sessionFlag(o, a, next)) throw new Error(`unknown option ${a}`);
  }
  const load = cachedEverything(o);
  // One line in, one line out. Nothing else may be written to stdout.
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg: Request;
    try {
      msg = JSON.parse(line);
    } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
      continue;
    }
    const answer = await handle(msg, load, version);
    if (answer) process.stdout.write(JSON.stringify(answer) + "\n");
  }
}
