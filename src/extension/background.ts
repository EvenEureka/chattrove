import { knownFor, putConversations, setProjects } from "./db.ts";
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
  void ensureEngine();
  if (details.reason === "install") void chrome.tabs.create({ url: chrome.runtime.getURL(PAGE) });
});

chrome.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
  if (msg.type === "upsert") {
    putConversations(msg.conversations)
      .then((summary) => {
        sendResponse({ ok: true, ...summary });
        chrome.runtime.sendMessage({ type: "changed", ids: msg.conversations.map((c) => c.id) } satisfies Msg).catch(() => {});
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
  if (msg.type === "label") {
    setProjects(msg.source, msg.projects)
      .then((ids) => {
        sendResponse({ ok: true, changed: ids.length });
        if (ids.length) chrome.runtime.sendMessage({ type: "changed", ids } satisfies Msg).catch(() => {});
      })
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg.type === "progress") {
    if (msg.state !== "running") void showBadge();
    return false;
  }
  if (msg.type === "ensureEngine") {
    ensureEngine()
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  return false;
});

/**
 * The search engine lives in an offscreen document: it keeps the index in
 * memory for as long as the browser runs, so the popup opens without loading
 * the whole library, and it is where the embedding model runs.
 */
let creating: Promise<void> | null = null;
async function ensureEngine(): Promise<void> {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: "engine/engine.html",
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: "Keeps the local search index and the embedding model in memory.",
    })
    .finally(() => (creating = null));
  await creating;
}

chrome.runtime.onStartup.addListener(() => void ensureEngine());

/** A red mark on the toolbar icon while the last sync of any site failed, so a silent break does not go unnoticed. */
async function showBadge(): Promise<void> {
  const keys = ["sync:chatgpt", "sync:claude", "sync:gemini"];
  const stored = await chrome.storage.local.get(keys);
  const failing = keys.filter((k) => (stored[k] as { state?: string } | undefined)?.state === "error");
  await chrome.action.setBadgeBackgroundColor({ color: "#a32d2d" });
  await chrome.action.setBadgeText({ text: failing.length ? "!" : "" });
  await chrome.action.setTitle({ title: failing.length ? `ChatTrove: sync failing (${failing.map((k) => k.slice(5)).join(", ")})` : "ChatTrove" });
}
chrome.runtime.onStartup.addListener(() => void showBadge());
