import { type Conversation, type Source, SOURCE_LABEL } from "./types.ts";

export interface HandoffOptions {
  /** Upper bound on the length of the whole prompt. */
  maxChars?: number;
  /** Upper bound on any one message inside it. */
  maxMessageChars?: number;
}

/** The assistants a conversation can be continued in, and where a new chat starts. */
export const HANDOFF_TARGETS: { source: Source; url: string }[] = [
  { source: "chatgpt", url: "https://chatgpt.com/" },
  { source: "claude", url: "https://claude.ai/new" },
  { source: "gemini", url: "https://gemini.google.com/app" },
  { source: "deepseek", url: "https://chat.deepseek.com/" },
  { source: "kimi", url: "https://www.kimi.com/" },
];

const CJK = /[㐀-鿿぀-ヿ가-힯]/g;

function mostlyCJK(conv: Conversation): boolean {
  const sample = conv.messages
    .filter((m) => m.role === "user")
    .slice(0, 5)
    .map((m) => m.text.slice(0, 400))
    .join("");
  if (!sample) return false;
  return (sample.match(CJK)?.length ?? 0) / sample.length > 0.2;
}

/**
 * A prompt that hands a past conversation to another assistant so the user can
 * carry on there. It always keeps the opening question (what the conversation
 * was about) and as many of the latest messages as fit, and says so when
 * messages in between were left out. The prompt ends where the user types
 * their next message.
 */
export function handoffPrompt(conv: Conversation, options: HandoffOptions = {}): string {
  const maxChars = options.maxChars ?? 30_000;
  const maxMessage = options.maxMessageChars ?? 6_000;
  const zh = mostlyCJK(conv);
  const from = SOURCE_LABEL[conv.source];
  const line = (i: number) => {
    const m = conv.messages[i];
    const text = m.text.length > maxMessage ? m.text.slice(0, maxMessage) + (zh ? "\n[…此条消息已截断…]" : "\n[…message cut short…]") : m.text;
    return `${m.role === "user" ? (zh ? "我" : "Me") : from}: ${text}`;
  };

  const head = zh
    ? `下面是我之前和 ${from} 的一段对话（标题：${conv.title}）。请先读完，然后接着帮我继续。`
    : `Below is a conversation I had earlier with ${from} (title: ${conv.title}). Read it, then help me carry on from where it stopped.`;
  const tail = zh ? "我接下来的问题：" : "My next message:";

  const n = conv.messages.length;
  const budget = maxChars - head.length - tail.length - 200;
  const firstLine = n ? line(0) : "";
  // Fill from the end backwards, after reserving room for the opening message.
  const kept: string[] = [];
  let used = firstLine.length;
  let i = n - 1;
  for (; i >= 1; i--) {
    const l = line(i);
    if (used + l.length + 2 > budget && kept.length > 0) break;
    kept.unshift(l);
    used += l.length + 2;
    if (used > budget) {
      i--;
      break;
    }
  }
  const omitted = i; // messages 1..i were left out
  const parts = [head, "", "<conversation>"];
  if (n) parts.push(firstLine);
  if (omitted > 0) parts.push(zh ? `[…中间省略了 ${omitted} 条消息…]` : `[…${omitted} messages in between left out…]`);
  parts.push(...kept, "</conversation>", "", tail + " ");
  return parts.join("\n\n").replace(/\n\n\n+/g, "\n\n");
}
