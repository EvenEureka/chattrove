import { knownFor, putConversations } from "./db.ts";
import type { Msg } from "./messages.ts";

const PAGE = "ui/search.html";

/** Clicking the toolbar icon opens the search page, or focuses it when it is already open. */
async function openSearch(): Promise<void> {
  const [page] = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] });
  if (page && page.tabId >= 0) {
    await chrome.tabs.update(page.tabId, { active: true });
    if (page.windowId >= 0) await chrome.windows.update(page.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: chrome.runtime.getURL(PAGE) });
  }
}

chrome.action.onClicked.addListener(() => void openSearch());

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") void openSearch();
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
