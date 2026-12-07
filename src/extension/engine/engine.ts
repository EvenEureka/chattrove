import { probesFor } from "../../core/locate.ts";
import { buildIndex, parseQuery, search, type SearchIndex } from "../../core/search.ts";
import { chunksFor, type ConvVectors, topMatches } from "../../core/semantic.ts";
import { type Conversation, type Source, SOURCES, zeroCounts } from "../../core/types.ts";
import { allConversations, allVectors, getConversations, putVectors } from "../db.ts";
import type { Hit, Msg, QueryReply, SemanticStatus } from "../messages.ts";
import { DIM, embed, loadModel } from "./embedder.ts";

/**
 * The search engine. It runs in an offscreen document that stays alive while
 * the browser runs, so the library is read from disk once, not on every popup.
 * It answers two kinds of question: which conversations contain these words,
 * and which are about the same thing as this sentence.
 *
 * An offscreen document has no chrome.storage; its one setting (search by
 * meaning on or off) is kept in localStorage.
 */
const convs = new Map<string, Conversation>();
const vectors = new Map<string, ConvVectors>();
let index: SearchIndex = buildIndex([]);
let dirty = false;

const SEMANTIC_KEY = "chattrove:semantic";
const status: SemanticStatus = { on: localStorage.getItem(SEMANTIC_KEY) === "1", state: "off", done: 0, total: 0 };

const ready = (async () => {
  for (const c of await allConversations()) convs.set(c.id, c);
  for (const v of await allVectors()) vectors.set(v.id, v);
  index = buildIndex([...convs.values()]);
  if (status.on) void runIndexer();
})();

function currentIndex(): SearchIndex {
  if (dirty) {
    index = buildIndex([...convs.values()]);
    dirty = false;
  }
  return index;
}

function counts(): Record<Source, number> {
  const out = zeroCounts();
  for (const c of convs.values()) out[c.source]++;
  return out;
}

function hitOf(c: Conversation): Hit {
  const h: Hit = { id: c.id, source: c.source, nativeId: c.nativeId, title: c.title, updatedAt: c.updatedAt, matchedMessages: 0 };
  if (c.url) h.url = c.url;
  if (c.project) h.project = c.project;
  return h;
}

function byWords(q: string, sources: Source[], limit: number): Hit[] {
  const terms = parseQuery(q);
  return search(currentIndex(), q, { sources, limit }).map((r) => {
    const c = r.conversation;
    const h = hitOf(c);
    h.matchedMessages = r.matchedMessages;
    if (r.snippet) {
      h.snippet = { text: r.snippet.text, highlights: r.snippet.highlights, messageIndex: r.snippet.messageIndex };
      h.probes = probesFor(c.messages[r.snippet.messageIndex].text, terms);
    } else if (c.messages.length) {
      h.snippet = { text: c.messages[0].text.slice(0, 180), highlights: [] };
    }
    return h;
  });
}

async function byMeaning(q: string, sources: Source[], exclude: string[], limit: number): Promise<Hit[]> {
  if (!status.on || status.state === "off" || status.state === "error" || status.state === "loading") return [];
  if (q.trim().length < 2 || vectors.size === 0) return [];
  const query = await queued(() => embed([q], "query"));
  return topMatches(vectors.values(), query, { sources, exclude: new Set(exclude), limit }).flatMap((m) => {
    const c = convs.get(m.id);
    if (!c) return [];
    const h = hitOf(c);
    h.semantic = true;
    const msg = c.messages[m.messageIndex];
    if (msg) {
      h.snippet = { text: msg.text.slice(0, 180), highlights: [], messageIndex: m.messageIndex };
      h.probes = probesFor(msg.text, []);
    }
    return [h];
  });
}

// ---------- embedding: one job at a time, queries ahead of indexing ----------

let chain: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
  const next = chain.then(job, job);
  chain = next.catch(() => {});
  return next;
}

function announce(): void {
  chrome.runtime.sendMessage({ type: "engine.status", status }).catch(() => {});
}

let indexing = false;
let again = false;

/** Embeds every conversation that has no vectors yet or has changed since they were made. */
async function runIndexer(): Promise<void> {
  if (indexing) {
    again = true;
    return;
  }
  indexing = true;
  try {
    status.state = "loading";
    status.error = undefined;
    announce();
    await loadModel((f) => {
      status.done = Math.round(f * 100);
      status.total = 100;
      announce();
    });
    do {
      again = false;
      const todo = [...convs.values()].filter((c) => vectors.get(c.id)?.updatedAt !== c.updatedAt);
      status.state = todo.length ? "indexing" : "ready";
      status.total = convs.size;
      status.done = convs.size - todo.length;
      announce();
      for (const c of todo) {
        if (!status.on) return;
        const chunks = chunksFor(c);
        const vecs = new Float32Array(chunks.length * DIM);
        for (let i = 0; i < chunks.length; i += 4) {
          const part = await queued(() => embed(chunks.slice(i, i + 4).map((x) => x.text), "passage"));
          vecs.set(part, i * DIM);
        }
        const row: ConvVectors = { id: c.id, source: c.source, updatedAt: c.updatedAt, messageIndex: chunks.map((x) => x.messageIndex), dim: DIM, vecs };
        vectors.set(c.id, row);
        await putVectors(row);
        status.done++;
        if (status.done % 5 === 0) announce();
      }
    } while (again);
    status.state = "ready";
    announce();
  } catch (e) {
    status.state = "error";
    status.error = String(e instanceof Error ? e.message : e);
    announce();
  } finally {
    indexing = false;
  }
}

// ---------- messages ----------

chrome.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
  if (msg.type === "changed") {
    void (async () => {
      await ready;
      if (msg.ids) {
        for (const c of await getConversations(msg.ids)) convs.set(c.id, c);
      } else {
        convs.clear();
        vectors.clear();
        for (const c of await allConversations()) convs.set(c.id, c);
        for (const v of await allVectors()) vectors.set(v.id, v);
      }
      dirty = true;
      if (status.on) void runIndexer();
    })();
    return false;
  }
  if (msg.type === "engine.query") {
    void ready.then(() => {
      const reply: QueryReply = { hits: byWords(msg.q, msg.sources.length ? msg.sources : SOURCES, msg.limit), counts: counts(), semantic: { ...status } };
      sendResponse(reply);
    });
    return true;
  }
  if (msg.type === "engine.semantic") {
    void ready
      .then(() => byMeaning(msg.q, msg.sources.length ? msg.sources : SOURCES, msg.exclude, msg.limit))
      .then((hits) => sendResponse({ hits }))
      .catch((e) => sendResponse({ hits: [], error: String(e) }));
    return true;
  }
  if (msg.type === "engine.setSemantic") {
    status.on = msg.on;
    localStorage.setItem(SEMANTIC_KEY, msg.on ? "1" : "0");
    if (msg.on) void ready.then(runIndexer);
    else {
      status.state = "off";
      announce();
    }
    sendResponse({ ...status });
    return false;
  }
  return false;
});
