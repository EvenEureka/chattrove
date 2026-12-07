import { openSearch } from "./overlay.ts";
import { bundleHeader } from "../core/importer.ts";
import { getConversations, knownFor, putConversations, setProjects } from "./db.ts";
import { importText } from "../core/importer.ts";
import { type LocalLink, type LocalStatus, type Msg, SITE, WEB_SOURCES } from "./messages.ts";

const PAGE = "ui/search.html";

const CONTENT: { match: string | string[]; file: string }[] = WEB_SOURCES().map((s) => ({ match: SITE[s]!.match, file: `content/${s}.js` }));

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

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "open-search") void openSearch(tab);
});
// For the end-to-end test, which cannot press a browser-level shortcut.
Object.assign(globalThis, { chattroveOpenSearch: openSearch });

chrome.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
  if (msg.type === "upsert") {
    putConversations(msg.conversations)
      .then((summary) => {
        sendResponse({ ok: true, ...summary });
        chrome.runtime.sendMessage({ type: "changed", ids: msg.conversations.map((c) => c.id) } satisfies Msg).catch(() => {});
        void queueForSharing(msg.conversations.map((c) => c.id));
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
  if (msg.type === "shareAll") {
    (async () => {
      const ids: string[] = [];
      for (const s of WEB_SOURCES()) for (const nativeId of Object.keys(await knownFor(s))) ids.push(`${s}:${nativeId}`);
      await queueForSharing(ids, true);
      sendResponse({ ok: true, queued: ids.length });
    })();
    return true;
  }
  if (msg.type === "pullLocal") {
    pullLocal().then((status) => sendResponse(status));
    return true;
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
  const keys = [...WEB_SOURCES().map((s) => `sync:${s}`), "sync:local"];
  const stored = await chrome.storage.local.get(keys);
  const failing = keys.filter((k) => (stored[k] as { state?: string } | undefined)?.state === "error");
  await chrome.action.setBadgeBackgroundColor({ color: "#a32d2d" });
  await chrome.action.setBadgeText({ text: failing.length ? "!" : "" });
  await chrome.action.setTitle({ title: failing.length ? `ChatTrove: sync failing (${failing.map((k) => k.slice(5)).join(", ")})` : "ChatTrove" });
}
chrome.runtime.onStartup.addListener(() => void showBadge());

// ---------- local coding sessions ----------

/**
 * Claude Code and Codex sessions live in files the browser cannot read.
 * `chattrove serve` hands them over on the loopback address; this asks it
 * every few minutes for what changed since the last time.
 */
let pulling: Promise<LocalStatus | null> | null = null;
function pullLocal(): Promise<LocalStatus | null> {
  pulling ??= doPullLocal().finally(() => (pulling = null));
  return pulling;
}

async function doPullLocal(): Promise<LocalStatus | null> {
  const stored = await chrome.storage.local.get(["local", "lastSync:local"]);
  const link = stored.local as LocalLink | undefined;
  if (!link?.url || !link.token) return null;
  const finish = async (status: LocalStatus) => {
    await chrome.storage.local.set({ "sync:local": status });
    await showBadge();
    return status;
  };
  let res: Response;
  try {
    const since = Number(stored["lastSync:local"] ?? 0);
    res = await fetch(`${link.url.replace(/\/+$/, "")}/sessions?since=${since}`, { headers: { Authorization: `Bearer ${link.token}` }, cache: "no-store" });
  } catch {
    return finish({ state: "offline", at: Date.now(), saved: 0 });
  }
  if (!res.ok) return finish({ state: "error", at: Date.now(), saved: 0, error: res.status === 401 ? "wrong token" : `HTTP ${res.status}` });
  try {
    const text = await res.text();
    const result = importText("local.ndjson", text);
    if (result.kind !== "bundle") return finish({ state: "error", at: Date.now(), saved: 0, error: "not a ChatTrove server" });
    for (let i = 0; i < result.conversations.length; i += 200) {
      const part = result.conversations.slice(i, i + 200);
      await putConversations(part);
      chrome.runtime.sendMessage({ type: "changed", ids: part.map((c) => c.id) } satisfies Msg).catch(() => {});
    }
    // The server says when it started reading; anything changed after that is picked up next time.
    const now = Number(JSON.parse(text.slice(0, text.indexOf("\n"))).now) || Date.now();
    await chrome.storage.local.set({ "lastSync:local": now });
    const sharing = link.share ? await pushShared(link) : undefined;
    if (sharing?.error) return finish({ state: "error", at: Date.now(), saved: result.conversations.length, error: sharing.error });
    return finish({ state: "done", at: Date.now(), saved: result.conversations.length, ...(sharing ? { shared: sharing.shared, waiting: sharing.waiting } : {}) });
  } catch (e) {
    return finish({ state: "error", at: Date.now(), saved: 0, error: String(e instanceof Error ? e.message : e) });
  }
}

chrome.alarms.create("pullLocal", { periodInMinutes: 5, delayInMinutes: 0.2 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "pullLocal") void pullLocal();
});

// ---------- sharing web conversations with the local program ----------

const SHARE_QUEUE = "shareQueue";
const isWeb = (id: string) => WEB_SOURCES().some((s) => id.startsWith(`${s}:`));

/** Remembers which web conversations changed, so they can be handed to `chattrove serve`. Does nothing unless sharing is on. */
async function queueForSharing(ids: string[], replace = false): Promise<void> {
  const stored = await chrome.storage.local.get(["local", SHARE_QUEUE]);
  if (!(stored.local as LocalLink | undefined)?.share) return;
  const queue = new Set<string>(replace ? [] : ((stored[SHARE_QUEUE] as string[] | undefined) ?? []));
  for (const id of ids) if (isWeb(id)) queue.add(id);
  await chrome.storage.local.set({ [SHARE_QUEUE]: [...queue] });
}

async function pushShared(link: LocalLink): Promise<{ shared: number; waiting: number; error?: string }> {
  let queue = ((await chrome.storage.local.get(SHARE_QUEUE))[SHARE_QUEUE] as string[] | undefined) ?? [];
  let shared = 0;
  while (queue.length) {
    const ids = queue.slice(0, 50);
    const conversations = await getConversations(ids);
    const body = [bundleHeader(), ...conversations.map((c) => JSON.stringify(c))].join("\n");
    let res: Response;
    try {
      res = await fetch(`${link.url.replace(/\/+$/, "")}/library`, { method: "POST", headers: { Authorization: `Bearer ${link.token}`, "content-type": "application/x-ndjson" }, body });
    } catch {
      return { shared, waiting: queue.length, error: "could not hand over web conversations" };
    }
    if (!res.ok) return { shared, waiting: queue.length, error: res.status === 403 ? "sharing is off on the local server" : `sharing failed (HTTP ${res.status})` };
    shared += conversations.length;
    queue = queue.slice(ids.length);
    await chrome.storage.local.set({ [SHARE_QUEUE]: queue });
  }
  return { shared, waiting: 0 };
}
