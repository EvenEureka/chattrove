import { type Conversation, type Message, pushMessage, stripInjected, titleFrom, toMs } from "../types.ts";

/**
 * Reads a Codex rollout file (`~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`)
 * one parsed line at a time.
 */
export class CodexParser {
  private messages: Message[] = [];
  private id: string | undefined;
  private cwd: string | undefined;
  private subagent = false;
  private automated = false;
  private first: number | undefined;
  private last: number | undefined;

  private fallbackId: string | undefined;

  constructor(fallbackId?: string) {
    this.fallbackId = fallbackId;
  }

  push(line: any): void {
    if (!line || typeof line !== "object") return;
    const ts = toMs(line.timestamp);

    if (line.type === "session_meta" && line.payload) {
      const p = line.payload;
      this.id ??= p.id;
      this.cwd ??= p.cwd;
      this.first ??= toMs(p.timestamp) ?? ts;
      if (p.parent_thread_id || (p.source && typeof p.source === "object" && p.source.subagent)) this.subagent = true;
      // `codex exec` runs: a script sent the prompt, nobody typed it.
      if (p.source === "exec" || (typeof p.originator === "string" && /(^|_)exec$/.test(p.originator))) this.automated = true;
      return;
    }

    // Newer files wrap items as {type:"response_item", payload:{...}}; older ones put the item at top level.
    const item = line.type === "response_item" ? line.payload : line;
    if (!item || item.type !== "message") return;
    if (item.role !== "user" && item.role !== "assistant") return;

    const text = textOf(item.content, item.role === "user" ? "input_text" : "output_text");
    if (!text) return;
    if (ts !== undefined) {
      this.first ??= ts;
      this.last = ts;
    }
    pushMessage(this.messages, item.role, text, ts);
  }

  finish(): Conversation | null {
    const nativeId = this.id ?? this.fallbackId;
    if (!nativeId || this.messages.length === 0) return null;
    const firstUser = this.messages.find((m) => m.role === "user");
    if (!firstUser) return null;
    const conv: Conversation = {
      id: `codex:${nativeId}`,
      source: "codex",
      nativeId,
      title: titleFrom(firstUser.text),
      createdAt: this.first ?? 0,
      updatedAt: this.last ?? this.first ?? 0,
      messages: this.messages,
    };
    if (this.cwd) conv.project = this.cwd;
    if (this.subagent) conv.subagent = true;
    if (this.automated && !this.subagent) conv.automated = true;
    return conv;
  }
}

function textOf(content: unknown, kind: string): string {
  if (typeof content === "string") return stripInjected(content);
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (block && (block.type === kind || block.type === "text") && typeof block.text === "string") {
      const t = stripInjected(block.text);
      if (t) parts.push(t);
    }
  }
  return parts.join("\n\n");
}

export function parseCodex(jsonl: string, fallbackId?: string): Conversation | null {
  const p = new CodexParser(fallbackId);
  for (const raw of jsonl.split("\n")) {
    if (!raw.trim()) continue;
    try {
      p.push(JSON.parse(raw));
    } catch {
      // partial trailing line
    }
  }
  return p.finish();
}
