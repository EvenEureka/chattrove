import { type Conversation, type Message, pushMessage, titleFrom } from "../../core/types.ts";
import type { Msg } from "../messages.ts";

/**
 * Gemini has no conversation endpoint a page script can call simply, so this
 * saves the conversation that is open on screen, and saves it again whenever
 * it grows. Chats never opened after install are not captured.
 */
const SETTLE_MS = 2500;

function conversationId(): string | null {
  return location.pathname.match(/\/(?:app|gem\/[^/]+)\/([A-Za-z0-9_-]{8,})/)?.[1] ?? null;
}

function read(): Conversation | null {
  const nativeId = conversationId();
  if (!nativeId) return null;
  const messages: Message[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("user-query, model-response")) {
    if (el.tagName.toLowerCase() === "user-query") {
      const node = el.querySelector<HTMLElement>(".query-text") ?? el;
      pushMessage(messages, "user", node.innerText.replace(/^\s*You said:?\s*/i, ""));
    } else {
      const node = el.querySelector<HTMLElement>("message-content") ?? el;
      pushMessage(messages, "assistant", node.innerText);
    }
  }
  if (messages.length === 0) return null;
  const sidebar = document.querySelector<HTMLElement>(".conversation.selected .conversation-title")?.innerText.trim();
  return {
    id: `gemini:${nativeId}`,
    source: "gemini",
    nativeId,
    title: sidebar || titleFrom(messages[0].text),
    createdAt: 0, // unknown from the page; the store keeps the first time it saw this chat
    updatedAt: Date.now(),
    url: `https://gemini.google.com/app/${nativeId}`,
    messages,
  };
}

let lastSaved = "";
let timer: ReturnType<typeof setTimeout> | undefined;

function capture(): void {
  const conv = read();
  if (!conv) return;
  const fingerprint = conv.id + "|" + conv.messages.length + "|" + conv.messages.reduce((n, m) => n + m.text.length, 0);
  if (fingerprint === lastSaved) return;
  // Ends with the user's turn: the answer is still on its way.
  if (conv.messages[conv.messages.length - 1].role === "user") return;
  lastSaved = fingerprint;
  chrome.runtime.sendMessage({ type: "upsert", conversations: [conv] } satisfies Msg).catch(() => {});
}

/** Waits until the page has been quiet for a moment, so a streaming answer is saved once, complete. */
function schedule(): void {
  clearTimeout(timer);
  timer = setTimeout(capture, SETTLE_MS);
}

new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
schedule();
