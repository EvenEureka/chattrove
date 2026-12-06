import { type Conversation, type Message, pushMessage, titleFrom, toMs } from "../types.ts";

/**
 * Parses one Kimi conversation from what the Kimi web app's own calls return:
 * `chat` (id, name, times) and `messages`, newest first, each with a `role`
 * and a list of `blocks`. Only `text` blocks are kept; `think`, `stage` and
 * tool blocks are left out. `origin` is the site it was read from
 * (www.kimi.com or www.kimi.ai), used for the link back.
 */
export function parseKimi(raw: any, origin = "https://www.kimi.com"): Conversation | null {
  const chat = raw?.chat;
  const all: any[] = raw?.messages;
  if (!chat?.id || !Array.isArray(all)) return null;

  const messages: Message[] = [];
  for (const m of branch(all)) {
    const role = m.role === "user" ? "user" : m.role === "assistant" ? "assistant" : null;
    if (!role) continue;
    const text = (Array.isArray(m.blocks) ? m.blocks : [])
      .map((b: any) => (typeof b?.text?.content === "string" ? b.text.content : ""))
      .filter(Boolean)
      .join("\n\n");
    if (!text.trim()) continue;
    pushMessage(messages, role, text, toMs(m.createTime));
  }
  if (messages.length === 0) return null;

  const nativeId = String(chat.id);
  const createdAt = toMs(chat.createTime) ?? messages[0].ts ?? 0;
  return {
    id: `kimi:${nativeId}`,
    source: "kimi",
    nativeId,
    title: (typeof chat.name === "string" && chat.name.trim()) || titleFrom(messages[0].text),
    createdAt,
    updatedAt: toMs(chat.updateTime) ?? createdAt,
    url: `${origin}/chat/${nativeId}`,
    messages,
  };
}

/** Oldest first. When every parent is present, follow parents from the newest message, so an edited branch is left out. */
function branch(newestFirst: any[]): any[] {
  const byId = new Map<unknown, any>(newestFirst.map((m) => [m?.id, m]));
  const path: any[] = [];
  const seen = new Set<unknown>();
  for (let m = newestFirst[0]; m && !seen.has(m.id); m = byId.get(m.parentId)) {
    seen.add(m.id);
    path.unshift(m);
  }
  // A path that stops early means parents are missing from the list; keep everything in order instead.
  const reachedRoot = path.length > 0 && !byId.has(path[0].parentId) && path.length >= newestFirst.length / 2;
  return reachedRoot ? path : [...newestFirst].reverse();
}
