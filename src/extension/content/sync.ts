import type { Conversation, Source } from "../../core/types.ts";
import type { Msg } from "../messages.ts";

export interface Head {
  nativeId: string;
  /** Milliseconds; undefined when the list does not say. */
  updatedAt?: number;
}

export interface SiteAdapter {
  source: Source;
  /** Every conversation the account has, newest first if the site allows. */
  list(): Promise<Head[]>;
  /** One full conversation, or null when it has no readable text. */
  fetch(nativeId: string): Promise<Conversation | null>;
}

const AUTO_SYNC_EVERY = 30 * 60 * 1000;
const BETWEEN_REQUESTS = 250;
const BATCH = 10;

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
  try {
    await send({ type: "progress", source, state: "running", done, total, saved });
    const knownRes = await send({ type: "known", source });
    const known: Record<string, number> = knownRes?.known ?? {};
    const heads = await adapter.list();
    // Timestamps from a list and from a detail call can differ by rounding; one second of slack avoids refetching forever.
    const todo = heads.filter((h) => known[h.nativeId] === undefined || (h.updatedAt !== undefined && h.updatedAt > known[h.nativeId] + 1000));
    total = todo.length;

    let batch: Conversation[] = [];
    const flush = async () => {
      if (batch.length === 0) return;
      const res = await send({ type: "upsert", conversations: batch });
      if (res?.ok) saved += batch.length;
      batch = [];
    };

    for (const head of todo) {
      try {
        const conv = await adapter.fetch(head.nativeId);
        if (conv) batch.push(conv);
      } catch (e) {
        console.warn("[ChatTrove] skipped", head.nativeId, e);
      }
      done++;
      if (batch.length >= BATCH) await flush();
      if (done % 5 === 0) await send({ type: "progress", source, state: "running", done, total, saved });
      await sleep(BETWEEN_REQUESTS);
    }
    await flush();
    await chrome.storage.local.set({ [`lastSync:${source}`]: Date.now() });
    await send({ type: "progress", source, state: "done", done, total, saved });
  } catch (e) {
    console.warn("[ChatTrove] sync failed", e);
    await send({ type: "progress", source, state: "error", done, total, saved, error: String(e instanceof Error ? e.message : e) });
  } finally {
    running = false;
  }
}

/** Syncs when the search page asks, and on page load if the last sync is old. */
export function install(adapter: SiteAdapter): void {
  chrome.runtime.onMessage.addListener((msg: Msg) => {
    if (msg.type === "sync") void runSync(adapter);
  });
  const key = `lastSync:${adapter.source}`;
  chrome.storage.local.get(key).then((v) => {
    const last = Number(v[key] ?? 0);
    if (Date.now() - last > AUTO_SYNC_EVERY) setTimeout(() => void runSync(adapter), 3000);
  });
}
