import { knownFor, putConversations } from "./db.ts";
import type { Msg } from "./messages.ts";

const PAGE = "ui/search.html";

const CONTENT: { match: string; file: string }[] = [
  { match: "https://chatgpt.com/*", file: "content/chatgpt.js" },
  { match: "https://claude.ai/*", file: "content/claude.js" },
  { match: "https://gemini.google.com/*", file: "content/gemini.js" },
];

/**
 * Tabs that were open before the extension was installed have no content
 * script in them. Put it there, so sync starts without the user reloading anything.
 */
async function injectIntoOpenTabs(): Promise<void> {
  for (const { match, file } of CONTENT) {
    for (const tab of await chrome.tabs.query({ url: match })) {
      if (tab.id === undefined) continue;
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [file] }).catch(() => {});
    }
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  void injectIntoOpenTabs();
  if (details.reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL(PAGE) });
});

chrome.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
  if (msg.type === "upsert") {
    putConversations(msg.conversations)
      .then((summary) => {
        sendResponse({ ok: true, ...summary });
        chrome.runtime.sendMessage({ type: "changed" } satisfies Msg).catch(() => {});
      })
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg.type === "known") {
    knownFor(msg.source)
      .then((known) => sendResponse({ ok: true, known }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  return false;
});
