import { type Conversation, type Message, pushMessage, stripInjected, titleFrom, toMs } from "../types.ts";

/**
 * Reads a Claude Code session file (`~/.claude/projects/<project>/<session>.jsonl`)
 * one parsed line at a time, so a multi-hundred-megabyte session never has to
 * be held in memory.
 */
export class ClaudeCodeParser {
  private messages: Message[] = [];
  private sessionId: string | undefined;
  private title: string | undefined;
  private customTitle: string | undefined;
  private cwd: string | undefined;
  private automated = false;
  private first: number | undefined;
  private last: number | undefined;

  private fallbackId: string | undefined;

  constructor(fallbackId?: string) {
    this.fallbackId = fallbackId;
  }

  push(line: any): void {
    if (!line || typeof line !== "object") return;
    const type = line.type;
    if (type === "ai-title" && typeof line.aiTitle === "string") this.title = line.aiTitle;
    else if (type === "custom-title" && typeof line.customTitle === "string") this.customTitle = line.customTitle;
    else if (type === "summary" && typeof line.summary === "string") this.title ??= line.summary;
    if (type !== "user" && type !== "assistant") return;
    if (line.isSidechain || line.isMeta) return;

    this.sessionId ??= line.sessionId;
    this.cwd ??= line.cwd;
    // Headless runs (`claude -p`, SDK scripts) record a non-interactive entrypoint.
    if (type === "user" && typeof line.entrypoint === "string" && /^sdk-(cli|ts|py)$/.test(line.entrypoint)) this.automated = true;
    const ts = toMs(line.timestamp);
    const text = textOf(line.message?.content);
    if (!text) return;
    if (ts !== undefined) {
      this.first ??= ts;
      this.last = ts;
    }
    pushMessage(this.messages, type, text, ts);
  }

  finish(): Conversation | null {
    const nativeId = this.sessionId ?? this.fallbackId;
    if (!nativeId || this.messages.length === 0) return null;
    const firstUser = this.messages.find((m) => m.role === "user");
    const conv: Conversation = {
      id: `claude-code:${nativeId}`,
      source: "claude-code",
      nativeId,
      title: this.customTitle ?? this.title ?? titleFrom(firstUser?.text ?? this.messages[0].text),
      createdAt: this.first ?? 0,
      updatedAt: this.last ?? this.first ?? 0,
      messages: this.messages,
    };
    if (this.cwd) conv.project = this.cwd;
    if (this.automated) conv.automated = true;
    return conv;
  }
}

/** Keeps typed text only: tool calls, tool results, thinking and attachments are dropped. */
function textOf(content: unknown): string {
  if (typeof content === "string") return stripInjected(content);
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (block && block.type === "text" && typeof block.text === "string") {
      const t = stripInjected(block.text);
      if (t) parts.push(t);
    }
  }
  return parts.join("\n\n");
}

export function parseClaudeCode(jsonl: string, fallbackId?: string): Conversation | null {
  const p = new ClaudeCodeParser(fallbackId);
  for (const raw of jsonl.split("\n")) {
    if (!raw.trim()) continue;
    try {
      p.push(JSON.parse(raw));
    } catch {
      // A session being written to can end in a partial line.
    }
  }
  return p.finish();
}
