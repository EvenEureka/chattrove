import { type Conversation, type Message, pushMessage, titleFrom, toMs } from "../types.ts";

/**
 * Parses one DeepSeek conversation as chat.deepseek.com's own history call
 * returns it: `chat_session` (id, title, times in seconds) and `chat_messages`,
 * each with a `role` of USER or ASSISTANT and a list of `fragments`. Only what
 * was typed (REQUEST) and what was answered (RESPONSE) is kept; reasoning,
 * search steps and interface tips are left out.
 */
export function parseDeepSeek(raw: any): Conversation | null {
  const session = raw?.chat_session;
  const all: any[] = raw?.chat_messages;
  if (!session?.id || !Array.isArray(all)) return null;

  const messages: Message[] = [];
  for (const m of branch(all, session.current_message_id)) {
    const role = m.role === "USER" ? "user" : m.role === "ASSISTANT" ? "assistant" : null;
    if (!role) continue;
    const keep = role === "user" ? "REQUEST" : "RESPONSE";
    const fragments: any[] = Array.isArray(m.fragments) ? m.fragments : [];
    // Older messages carry their text in `content` instead of fragments.
    const text = fragments.length
      ? fragments.filter((f) => f?.type === keep && typeof f.content === "string").map((f) => f.content).join("\n\n")
      : typeof m.content === "string" ? m.content : "";
    if (!text.trim()) continue;
    pushMessage(messages, role, text, toMs(m.inserted_at));
  }
  if (messages.length === 0) return null;

  const nativeId = String(session.id);
  const createdAt = toMs(session.inserted_at) ?? messages[0].ts ?? 0;
  return {
    id: `deepseek:${nativeId}`,
    source: "deepseek",
    nativeId,
    title: (typeof session.title === "string" && session.title.trim()) || titleFrom(messages[0].text),
    createdAt,
    updatedAt: toMs(session.updated_at) ?? createdAt,
    url: `https://chat.deepseek.com/a/chat/s/${nativeId}`,
    messages,
  };
}

/** An edited or regenerated message leaves a second branch; follow parents from the current message. */
function branch(all: any[], current: unknown): any[] {
  const byId = new Map<unknown, any>(all.map((m) => [m?.message_id, m]));
  if (current === undefined || current === null || !byId.has(current)) return all;
  const path: any[] = [];
  const seen = new Set<unknown>();
  for (let m = byId.get(current); m && !seen.has(m.message_id); m = byId.get(m.parent_id)) {
    seen.add(m.message_id);
    path.unshift(m);
  }
  return path;
}
