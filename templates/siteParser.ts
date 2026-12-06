// Template for a parser. Copy to src/core/parsers/<site>.ts. A parser is a pure function:
// the site's JSON in, a Conversation out. That makes it testable without a browser (test/parsers.test.ts).
import { type Conversation, type Message, pushMessage, titleFrom, toMs } from "../types.ts";

export function parseExample(raw: any): Conversation | null {
  if (!raw?.id || !Array.isArray(raw.messages)) return null;

  const messages: Message[] = [];
  for (const m of raw.messages) {
    const role = m.role === "user" ? "user" : m.role === "assistant" ? "assistant" : null;
    if (!role) continue;
    // Keep what was typed and what was answered. Leave out reasoning, tool output and attachments.
    const text = typeof m.text === "string" ? m.text : "";
    if (!text.trim()) continue;
    pushMessage(messages, role, text, toMs(m.created_at));
  }
  if (messages.length === 0) return null;

  const nativeId = String(raw.id);
  const createdAt = toMs(raw.created_at) ?? messages[0].ts ?? 0;
  return {
    id: `example:${nativeId}`,
    source: "example" as never,
    nativeId,
    title: (typeof raw.title === "string" && raw.title.trim()) || titleFrom(messages[0].text),
    createdAt,
    updatedAt: toMs(raw.updated_at) ?? createdAt,
    url: `https://chat.example.com/c/${nativeId}`, // must contain nativeId: jump-to-sentence checks the address for it
    messages,
  };
}
