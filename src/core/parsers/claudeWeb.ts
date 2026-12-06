import { type Conversation, type Message, pushMessage, titleFrom, toMs } from "../types.ts";

/**
 * Parses one claude.ai conversation object. The official data export
 * (`conversations.json`) and the site's own conversation API share this shape:
 * `chat_messages` with `sender` of `human` or `assistant`.
 */
export function parseClaudeWeb(raw: any): Conversation | null {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.chat_messages)) return null;
  const nativeId: string | undefined = raw.uuid;
  if (!nativeId) return null;

  const messages: Message[] = [];
  for (const m of branch(raw)) {
    const role = m.sender === "human" ? "user" : m.sender === "assistant" ? "assistant" : null;
    if (!role) continue;
    const text = textOf(m);
    if (!text) continue;
    pushMessage(messages, role, text, toMs(m.created_at));
  }
  if (messages.length === 0) return null;

  const createdAt = toMs(raw.created_at) ?? messages[0].ts ?? 0;
  return {
    id: `claude:${nativeId}`,
    source: "claude",
    nativeId,
    title: (typeof raw.name === "string" && raw.name.trim()) || titleFrom(messages[0].text),
    createdAt,
    updatedAt: toMs(raw.updated_at) ?? createdAt,
    url: `https://claude.ai/chat/${nativeId}`,
    messages,
  };
}

/**
 * The API returns every branch of an edited conversation. When it names the
 * current leaf, follow parents from there; otherwise keep the given order.
 */
function branch(raw: any): any[] {
  const all: any[] = raw.chat_messages;
  const leaf = raw.current_leaf_message_uuid;
  if (!leaf) return all;
  const byId = new Map<string, any>(all.map((m) => [m.uuid, m]));
  if (!byId.has(leaf)) return all;
  const path: any[] = [];
  const seen = new Set<string>();
  let id: string | undefined = leaf;
  while (id && byId.has(id) && !seen.has(id)) {
    seen.add(id);
    const m = byId.get(id);
    path.push(m);
    id = m.parent_message_uuid;
  }
  return path.reverse();
}

function textOf(m: any): string {
  if (Array.isArray(m.content)) {
    const parts = m.content
      .filter((b: any) => b && b.type === "text" && typeof b.text === "string")
      .map((b: any) => b.text.trim())
      .filter(Boolean);
    if (parts.length) return parts.join("\n\n");
  }
  return typeof m.text === "string" ? m.text.trim() : "";
}
