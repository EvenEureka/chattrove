import { parseChatGPT } from "./parsers/chatgpt.ts";
import { chatroveSource, isChatroveArchive, parseChatrove } from "./parsers/chatrove.ts";
import { parseClaudeCode } from "./parsers/claudeCode.ts";
import { parseClaudeWeb } from "./parsers/claudeWeb.ts";
import { parseCodex } from "./parsers/codex.ts";
import { type Conversation, SOURCES } from "./types.ts";

export const BUNDLE_FORMAT = "chattrove-bundle";
export const BUNDLE_VERSION = 1;

/** First line of a bundle file. Every following line is one `Conversation` as JSON. */
export function bundleHeader(): string {
  return JSON.stringify({ format: BUNDLE_FORMAT, version: BUNDLE_VERSION, createdAt: Date.now() });
}

export type ImportKind = "bundle" | "chatrove-archive" | "chatgpt-export" | "claude-export" | "claude-code" | "codex" | "unknown";

export interface ImportResult {
  kind: ImportKind;
  conversations: Conversation[];
  /** Records that were present but could not be turned into a conversation. */
  skipped: number;
}

/**
 * Turns the text of any supported file into conversations. The format is
 * recognised from the content, so the user never has to say what a file is.
 */
export function importText(name: string, text: string): ImportResult {
  const trimmed = text.trimStart();
  if (trimmed.startsWith("[")) return importExportArray(trimmed);
  if (/^\{\s*"export_metadata"/.test(trimmed)) {
    const archive = importChatroveArchive(trimmed);
    if (archive) return archive;
  }
  return importLines(name, trimmed);
}

function importChatroveArchive(text: string): ImportResult | null {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isChatroveArchive(data)) return null;
  const source = chatroveSource(data.export_metadata.account_email);
  const conversations: Conversation[] = [];
  let skipped = 0;
  for (const raw of data.conversations) {
    const c = parseChatrove(raw, source);
    if (c) conversations.push(c);
    else skipped++;
  }
  return { kind: "chatrove-archive", conversations, skipped };
}

function importExportArray(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { kind: "unknown", conversations: [], skipped: 0 };
  }
  if (!Array.isArray(data) || data.length === 0) return { kind: "unknown", conversations: [], skipped: 0 };

  const sample = data.find((d) => d && typeof d === "object") as any;
  const kind: ImportKind = sample?.mapping ? "chatgpt-export" : Array.isArray(sample?.chat_messages) ? "claude-export" : "unknown";
  if (kind === "unknown") return { kind, conversations: [], skipped: data.length };

  const parse = kind === "chatgpt-export" ? parseChatGPT : parseClaudeWeb;
  const conversations: Conversation[] = [];
  let skipped = 0;
  for (const raw of data) {
    const c = parse(raw);
    if (c) conversations.push(c);
    else skipped++;
  }
  return { kind, conversations, skipped };
}

function importLines(name: string, text: string): ImportResult {
  const nl = text.indexOf("\n");
  const firstLine = nl < 0 ? text : text.slice(0, nl);
  let first: any;
  try {
    first = JSON.parse(firstLine);
  } catch {
    return { kind: "unknown", conversations: [], skipped: 0 };
  }

  if (first?.format === BUNDLE_FORMAT) {
    const conversations: Conversation[] = [];
    let skipped = 0;
    for (const line of text.slice(nl + 1).split("\n")) {
      if (!line.trim()) continue;
      try {
        const c = JSON.parse(line);
        if (isConversation(c)) conversations.push(c);
        else skipped++;
      } catch {
        skipped++;
      }
    }
    return { kind: "bundle", conversations, skipped };
  }

  // A single raw session file. Codex rollouts start with session_meta or carry response_item lines.
  const fallbackId = name.replace(/^.*[\\/]/, "").replace(/\.jsonl$/, "");
  const isCodex = first?.type === "session_meta" || /"type":\s*"response_item"/.test(text.slice(0, 20_000));
  const conv = isCodex ? parseCodex(text, fallbackId) : parseClaudeCode(text, fallbackId);
  const kind: ImportKind = isCodex ? "codex" : "claude-code";
  return conv ? { kind, conversations: [conv], skipped: 0 } : { kind, conversations: [], skipped: 1 };
}

function isConversation(c: any): c is Conversation {
  return (
    c &&
    typeof c.id === "string" &&
    SOURCES.includes(c.source) &&
    typeof c.title === "string" &&
    Array.isArray(c.messages) &&
    c.messages.every((m: any) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
  );
}
