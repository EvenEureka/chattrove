import type { Conversation, Source } from "../../core/types.ts";
import type { Msg } from "../messages.ts";

export interface Head {
  nativeId: string;
  /** Milliseconds; undefined when the list does not say. */
  updatedAt?: number;
}

/** A list of heads; `partial` names a part of the history that could not be listed this time. */
export type Heads = Head[] & { partial?: string };

export interface SiteAdapter {
  source: Source;
  /** Every conversation the account has, newest first if the site allows. */
  list(): Promise<Heads>;
  /** One full conversation, or null when it has no readable text. */
  fetch(nativeId: string): Promise<Conversation | null>;
  /** After `list()`: `nativeId → project name` for conversations that belong to a project. */
  projects?(): Record<string, string>;
}

/** A sync that finds nothing new costs one list call, so it can run often. */
const AUTO_SYNC_EVERY = 5 * 60 * 1000;
const BETWEEN_REQUESTS = 250;
const BATCH = 10;
const PARALLEL = 3;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function send(msg: Msg): Promise<any> {
  return chrome.runtime.sendMessage(msg).catch(() => undefined);
}

/** GET a same-site JSON endpoint with the user's own session; waits and retries when rate-limited. */
export async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { credentials: "include", headers });
    if (res.status === 429 && attempt < 4) {
      await sleep(5000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`${res.status} ${new URL(url, location.href).pathname}`);
    return res.json();
  }
}

let running = false;

export interface SyncStatus {
  state: "running" | "done" | "error";
  done: number;
  total: number;
  saved: number;
  at: number;
  error?: string;
}

/**
 * Downloads every conversation that is new or has changed since the last sync.
 * The loop lives in the page, so it keeps going while the tab stays open.
 */
export async function runSync(adapter: SiteAdapter): Promise<void> {
  if (running) return;
  running = true;
  const { source } = adapter;
  let done = 0;
  let total = 0;
  let saved = 0;
  const report = async (state: SyncStatus["state"], error?: string) => {
    const status: SyncStatus = { state, done, total, saved, at: Date.now() };
    if (error) status.error = error;
    // Kept in storage as well, so a popup opened mid-sync can show where it stands.
    await chrome.storage.local.set({ [`sync:${source}`]: status }).catch(() => {});
    await send({ type: "progress", source, state, done, total, saved, error });
  };
  try {
    await report("running");
    // A site with more than one address (Kimi) is continued on the one the user is signed in to.
    await chrome.storage.local.set({ [`origin:${source}`]: location.origin }).catch(() => {});
    const knownRes = await send({ type: "known", source });
    const known: Record<string, number> = knownRes?.known ?? {};
    // Conversations that held no readable text last time; skipped until they change.
    const emptyKey = `empty:${source}`;
    const empty = ((await chrome.storage.local.get(emptyKey))[emptyKey] ?? {}) as Record<string, number>;
    const heads = await adapter.list();
    // An account that had conversations and now lists none means the site changed, not that the history is gone.
    if (heads.length === 0 && Object.keys(known).length > 0) throw new Error("the site returned an empty list");
    const todo = heads.filter((h) => {
      const have = known[h.nativeId] ?? empty[h.nativeId];
      return have === undefined || (h.updatedAt !== undefined && h.updatedAt > have + 1000);
    });
    total = todo.length;
    await report("running");

    let batch: Conversation[] = [];
    const flush = async () => {
      if (batch.length === 0) return;
      const sending = batch;
      batch = [];
      const res = await send({ type: "upsert", conversations: sending });
      if (res?.ok) saved += sending.length;
    };

    let next = 0;
    let failed = 0;
    let lastFailure = "";
    const worker = async () => {
      while (next < todo.length) {
        const head = todo[next++];
        try {
          const conv = await adapter.fetch(head.nativeId);
          if (conv) {
            // The list and the detail call can disagree on the update time. Keep the later one,
            // so the next sync sees this conversation as up to date instead of fetching it again.
            if (head.updatedAt !== undefined && head.updatedAt > conv.updatedAt) conv.updatedAt = head.updatedAt;
            batch.push(conv);
          } else {
            empty[head.nativeId] = head.updatedAt ?? Date.now();
          }
        } catch (e) {
          console.warn("[ChatTrove] skipped", head.nativeId, e);
          failed++;
          lastFailure = String(e instanceof Error ? e.message : e);
        }
        done++;
        if (batch.length >= BATCH) await flush();
        if (done % 5 === 0) await report("running");
        await sleep(BETWEEN_REQUESTS);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    await flush();
    // Conversations stored before their project was known get its name now.
    const projects = adapter.projects?.();
    if (projects && Object.keys(projects).length) await send({ type: "label", source, projects });
    await chrome.storage.local.set({ [`lastSync:${source}`]: Date.now(), [emptyKey]: empty });
    // Say so when it did not all work: many conversations unreadable, or part of the history not listed.
    if (failed >= 3 && failed * 2 >= total) await report("error", `${failed} of ${total} conversations could not be read (${lastFailure})`);
    else if (heads.partial) await report("error", `${heads.partial} could not be listed`);
    else await report("done");
  } catch (e) {
    console.warn("[ChatTrove] sync failed", e);
    await report("error", String(e instanceof Error ? e.message : e));
  } finally {
    running = false;
  }
}

/** Syncs when asked, and on page load if the last sync is old. Safe to call twice in one page. */
export function install(adapter: SiteAdapter): boolean {
  const g = globalThis as { __chattroveInstalled?: boolean };
  if (g.__chattroveInstalled) return false;
  g.__chattroveInstalled = true;
  chrome.runtime.onMessage.addListener((msg: Msg) => {
    if (msg.type === "sync") void runSync(adapter);
  });
  const key = `lastSync:${adapter.source}`;
  const maybe = () =>
    chrome.storage.local.get(key).then((v) => {
      const last = Number(v[key] ?? 0);
      if (Date.now() - last > AUTO_SYNC_EVERY) void runSync(adapter);
    });
  setTimeout(maybe, 3000);
  // Chat tabs stay open for days; keep syncing while this one is in view, and when the user comes back to it.
  setInterval(() => document.visibilityState === "visible" && void maybe(), 60_000);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void maybe());
  return true;
}
