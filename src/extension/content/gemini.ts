import { type Conversation, type Message, pushMessage, titleFrom } from "../../core/types.ts";
import type { Msg } from "../messages.ts";
import { installJump } from "./jump.ts";

/**
 * Gemini has no conversation endpoint a page script can call simply, so this
 * works from the page itself:
 *  - every chat listed in the sidebar is saved by title, so it can be found and reopened;
 *  - the chat open on screen is saved in full, and saved again whenever it grows.
 */
const SETTLE_MS = 2500;
const ID = /\/(?:app|gem\/[^/]+)\/([A-Za-z0-9_-]{8,})/;

const g = globalThis as { __chattroveInstalled?: boolean };

function send(msg: Msg): Promise<any> {
  return chrome.runtime.sendMessage(msg).catch(() => undefined);
}

function conversationId(): string | null {
  return location.pathname.match(ID)?.[1] ?? null;
}

function sidebarLinks(): { nativeId: string; title: string; current: boolean }[] {
  const out: { nativeId: string; title: string; current: boolean }[] = [];
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href*="/app/"], a[href*="/gem/"]')) {
    const nativeId = (a.getAttribute("href") ?? "").match(ID)?.[1];
    const title = a.innerText.trim().split("\n")[0]?.trim();
    if (nativeId && title) out.push({ nativeId, title, current: a.getAttribute("aria-current") === "page" });
  }
  return out;
}

function currentTitle(nativeId: string, fallback: string): string {
  const fromSidebar = sidebarLinks().find((l) => l.nativeId === nativeId)?.title;
  if (fromSidebar) return fromSidebar;
  const fromTab = document.title.replace(/\s*[-–|]\s*(Google\s+)?Gemini\s*$/i, "").trim();
  if (fromTab && !/^(Google\s+)?Gemini$/i.test(fromTab)) return fromTab;
  return titleFrom(fallback);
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
  return {
    id: `gemini:${nativeId}`,
    source: "gemini",
    nativeId,
    title: currentTitle(nativeId, messages[0].text),
    createdAt: 0, // unknown from the page; the store keeps the first time it saw this chat
    updatedAt: Date.now(),
    url: `https://gemini.google.com/app/${nativeId}`,
    messages,
  };
}

let lastSaved = "";
const listed = new Set<string>();

async function capture(): Promise<void> {
  // Sidebar: save chats not seen before by title only. A chat already stored in full is never replaced by a title.
  const fresh = sidebarLinks().filter((l) => !listed.has(l.nativeId));
  if (fresh.length) {
    const known: Record<string, number> = (await send({ type: "known", source: "gemini" }))?.known ?? {};
    const stubs: Conversation[] = [];
    for (const l of fresh) {
      listed.add(l.nativeId);
      if (known[l.nativeId] !== undefined) continue;
      stubs.push({
        id: `gemini:${l.nativeId}`,
        source: "gemini",
        nativeId: l.nativeId,
        title: l.title,
        createdAt: 0,
        updatedAt: 0,
        url: `https://gemini.google.com/app/${l.nativeId}`,
        messages: [],
      });
    }
    if (stubs.length) await send({ type: "upsert", conversations: stubs });
  }

  const conv = read();
  if (!conv) return;
  // Ends with the user's turn: the answer is still on its way.
  if (conv.messages[conv.messages.length - 1].role === "user") return;
  const fingerprint = conv.id + "|" + conv.title + "|" + conv.messages.length + "|" + conv.messages.reduce((n, m) => n + m.text.length, 0);
  if (fingerprint === lastSaved) return;
  lastSaved = fingerprint;
  listed.add(conv.nativeId);
  await send({ type: "upsert", conversations: [conv] });
}

if (!g.__chattroveInstalled) {
  g.__chattroveInstalled = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Waits until the page has been quiet for a moment, so a streaming answer is saved once, complete. */
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void capture(), SETTLE_MS);
  };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  schedule();
  installJump("gemini");
}
