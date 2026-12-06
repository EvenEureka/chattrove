import type { ConvVectors } from "../core/semantic.ts";
import type { Conversation, Source } from "../core/types.ts";

/**
 * Local store for the extension. `conversations` holds full conversations;
 * `heads` holds one small row per conversation so that sync can ask "what do I
 * already have, and how fresh" without loading any message text.
 */
const DB_NAME = "chattrove";
const DB_VERSION = 2;

interface Head {
  id: string;
  source: Source;
  nativeId: string;
  updatedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("conversations")) db.createObjectStore("conversations", { keyPath: "id" });
      if (!db.objectStoreNames.contains("heads")) db.createObjectStore("heads", { keyPath: "id" }).createIndex("source", "source");
      // Version 2: embeddings for search by meaning, one row per conversation.
      if (!db.objectStoreNames.contains("vectors")) db.createObjectStore("vectors", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export interface PutSummary {
  added: number;
  updated: number;
}

/**
 * Inserts or replaces conversations by id. A conversation that arrives without
 * a creation time (a page capture cannot know it) keeps the one already stored.
 */
export async function putConversations(conversations: Conversation[]): Promise<PutSummary> {
  const summary: PutSummary = { added: 0, updated: 0 };
  if (conversations.length === 0) return summary;
  const db = await open();
  const tx = db.transaction(["conversations", "heads"], "readwrite");
  const convs = tx.objectStore("conversations");
  const heads = tx.objectStore("heads");
  const now = Date.now();
  for (const incoming of conversations) {
    const existing = (await wrap(heads.get(incoming.id))) as Head | undefined;
    const c = { ...incoming };
    if (!c.createdAt) {
      const old = existing ? ((await wrap(convs.get(c.id))) as Conversation | undefined) : undefined;
      c.createdAt = old?.createdAt || now;
    }
    if (!c.updatedAt) c.updatedAt = now;
    convs.put(c);
    heads.put({ id: c.id, source: c.source, nativeId: c.nativeId, updatedAt: c.updatedAt } satisfies Head);
    if (existing) summary.updated++;
    else summary.added++;
  }
  await finished(tx);
  return summary;
}

/** Sets the project name of stored conversations; returns the ids whose name changed. */
export async function setProjects(source: Source, projects: Record<string, string>): Promise<string[]> {
  const db = await open();
  const tx = db.transaction("conversations", "readwrite");
  const store = tx.objectStore("conversations");
  const changed: string[] = [];
  for (const [nativeId, project] of Object.entries(projects)) {
    const c = (await wrap(store.get(`${source}:${nativeId}`))) as Conversation | undefined;
    if (!c || c.project === project) continue;
    c.project = project;
    store.put(c);
    changed.push(c.id);
  }
  await finished(tx);
  return changed;
}

export async function allConversations(): Promise<Conversation[]> {
  const db = await open();
  return wrap(db.transaction("conversations").objectStore("conversations").getAll()) as Promise<Conversation[]>;
}

/** `nativeId → updatedAt` for one source. */
export async function knownFor(source: Source): Promise<Record<string, number>> {
  const db = await open();
  const rows = (await wrap(db.transaction("heads").objectStore("heads").index("source").getAll(source))) as Head[];
  const out: Record<string, number> = {};
  for (const r of rows) out[r.nativeId] = r.updatedAt;
  return out;
}

export async function getConversations(ids: string[]): Promise<Conversation[]> {
  if (ids.length === 0) return [];
  const db = await open();
  const store = db.transaction("conversations").objectStore("conversations");
  const rows = await Promise.all(ids.map((id) => wrap(store.get(id)) as Promise<Conversation | undefined>));
  return rows.filter((c): c is Conversation => !!c);
}

export async function allVectors(): Promise<ConvVectors[]> {
  const db = await open();
  return wrap(db.transaction("vectors").objectStore("vectors").getAll()) as Promise<ConvVectors[]>;
}

export async function putVectors(v: ConvVectors): Promise<void> {
  const db = await open();
  const tx = db.transaction("vectors", "readwrite");
  tx.objectStore("vectors").put(v);
  await finished(tx);
}

export async function clearAll(): Promise<void> {
  const db = await open();
  const tx = db.transaction(["conversations", "heads", "vectors"], "readwrite");
  tx.objectStore("conversations").clear();
  tx.objectStore("heads").clear();
  tx.objectStore("vectors").clear();
  await finished(tx);
}
