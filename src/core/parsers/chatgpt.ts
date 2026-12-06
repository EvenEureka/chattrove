import { type Conversation, type Message, pushMessage, titleFrom, toMs } from "../types.ts";

/**
 * Parses one ChatGPT conversation object. The official data export
 * (`conversations.json`) and the site's own conversation API share this shape:
 * a `mapping` of nodes linked by `parent`, with `current_node` naming the leaf
 * of the branch the user last saw.
 */
export function parseChatGPT(raw: any): Conversation | null {
  if (!raw || typeof raw !== "object" || !raw.mapping) return null;
  const nativeId: string | undefined = raw.conversation_id ?? raw.id;
  if (!nativeId) return null;

  const messages: Message[] = [];
  for (const node of branch(raw)) {
    const m = node?.message;
    if (!m) continue;
    const role = m.author?.role;
    if (role !== "user" && role !== "assistant") continue;
    if (m.metadata?.is_visually_hidden_from_conversation) continue;
    const text = textOf(m.content);
    if (!text) continue;
    pushMessage(messages, role, text, toMs(m.create_time));
  }
  if (messages.length === 0) return null;

  const createdAt = toMs(raw.create_time) ?? messages[0].ts ?? 0;
  return {
    id: `chatgpt:${nativeId}`,
    source: "chatgpt",
    nativeId,
    title: (typeof raw.title === "string" && raw.title.trim()) || titleFrom(messages[0].text),
    createdAt,
    updatedAt: toMs(raw.update_time) ?? createdAt,
    url: `https://chatgpt.com/c/${nativeId}`,
    messages,
  };
}

/** Nodes from the root to `current_node`; edited-away branches are left out. */
function branch(raw: any): any[] {
  const mapping = raw.mapping as Record<string, any>;
  if (raw.current_node && mapping[raw.current_node]) {
    const path: any[] = [];
    const seen = new Set<string>();
    let id: string | null | undefined = raw.current_node;
    while (id && mapping[id] && !seen.has(id)) {
      seen.add(id);
      path.push(mapping[id]);
      id = mapping[id].parent;
    }
    return path.reverse();
  }
  return Object.values(mapping).sort(
    (a: any, b: any) => (a?.message?.create_time ?? 0) - (b?.message?.create_time ?? 0),
  );
}

function textOf(content: any): string {
  if (!content) return "";
  if (content.content_type !== "text" && content.content_type !== "multimodal_text") return "";
  if (!Array.isArray(content.parts)) return "";
  return content.parts
    .filter((p: unknown) => typeof p === "string")
    .join("\n")
    .trim();
}
