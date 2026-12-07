import { type Conversation, type Message, type Source, pushMessage } from "../types.ts";

/**
 * The portable JSON archive written by Chatrove (github.com/vuhuutam459-max/chatrove, formerly
 * Gemini Vault), so that someone who kept their history there can bring it along:
 *
 *   { export_metadata: { account_email, ... },
 *     conversations: [{ id, title, created_time, updated_time,
 *                       messages: [{ role, content, timestamp }],
 *                       canvas_artifacts: [{ content, parent_message_index }] }] }
 *
 * The archive does not say which assistant a conversation came from. That tool files ChatGPT and
 * Claude imports under accounts named "ChatGPT" and "Claude"; everything else in it is Gemini.
 */
export function isChatroveArchive(data: any): boolean {
  return !!data && typeof data === "object" && typeof data.export_metadata === "object" && Array.isArray(data.conversations);
}

export function chatroveSource(account: unknown): Source {
  const a = String(account ?? "").toLowerCase();
  return a === "chatgpt" ? "chatgpt" : a === "claude" ? "claude" : "gemini";
}

const ms = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? (v < 1e11 ? v * 1000 : v) : typeof v === "string" ? Date.parse(v) || 0 : 0);

export function parseChatrove(raw: any, source: Source): Conversation | null {
  if (!raw || typeof raw.id !== "string" || !Array.isArray(raw.messages)) return null;
  // A document made beside the chat ("canvas") is kept with the answer that produced it.
  const extra = new Map<number, string[]>();
  for (const a of Array.isArray(raw.canvas_artifacts) ? raw.canvas_artifacts : []) {
    if (typeof a?.content !== "string" || !a.content.trim()) continue;
    const at = typeof a.parent_message_index === "number" ? a.parent_message_index : raw.messages.length - 1;
    extra.set(at, [...(extra.get(at) ?? []), a.content]);
  }
  const messages: Message[] = [];
  raw.messages.forEach((m: any, i: number) => {
    const role = m?.role === "user" ? "user" : m?.role === "assistant" || m?.role === "model" ? "assistant" : null;
    if (!role || typeof m.content !== "string") return;
    const text = [m.content, ...(extra.get(i) ?? [])].join("\n\n");
    pushMessage(messages, role, text, ms(m.timestamp) || undefined);
  });
  if (messages.length === 0) return null;
  const createdAt = ms(raw.created_time) || messages[0].ts || 0;
  const updatedAt = ms(raw.updated_time) || messages[messages.length - 1].ts || createdAt;
  return { id: `${source}:${raw.id}`, source, nativeId: raw.id, title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : messages[0].text.slice(0, 60), createdAt, updatedAt, messages };
}
