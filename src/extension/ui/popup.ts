import { continuedFrom, HANDOFF_TARGETS, handoffBrief, lineage } from "../../core/handoff.ts";
import { fold, highlightRanges, parseQuery } from "../../core/search.ts";
import { type Conversation, type Source, SOURCE_LABEL, SOURCES, zeroCounts } from "../../core/types.ts";
import { getConversations } from "../db.ts";
import { type Hit, type Msg, type QueryReply, type SemanticStatus, SITE, WEB_SOURCES } from "../messages.ts";
import { OVERLAY_FRESH_MS, OVERLAY_KEY } from "../overlay.ts";
import { renderMarkdown } from "./md.ts";
import { appendMarked, applyLook, el, fmtShort, keyHint, onSyncedOrigin, resumeCommand, tile } from "./common.ts";
import { locale, t } from "./i18n.ts";

/**
 * The popup: type, arrow keys, Enter.
 *  - Enter goes back to the original conversation, at the message that matched
 *    (for a coding session it copies the resume command);
 *  - Ctrl/Cmd+Enter opens it in the library page to read in full;
 *  - Alt+1…4 continues the conversation in ChatGPT, Claude, Gemini or DeepSeek.
 * Searching is done by the engine document, so the popup holds no data itself.
 */
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = $<HTMLInputElement>("q");
const resultsEl = $("results");
const chips = $("chips");
const statusEl = $("status");
const previewEl = $("preview");
const cols = document.querySelector<HTMLElement>(".cols")!;

applyLook();

// ---------- toolbar popup, or a layer over the page ----------

const framed = window.top !== window;
const nonce = new URLSearchParams(location.hash.slice(1)).get("overlay");
if (framed) document.documentElement.classList.add("overlay", "pending");

/** Inside a frame this page only comes alive when the extension itself put it there a moment ago. */
async function admitted(): Promise<boolean> {
  if (!framed) return true;
  const note = (await chrome.storage.session.get(OVERLAY_KEY))[OVERLAY_KEY] as { nonce: string; at: number } | undefined;
  return !!nonce && note?.nonce === nonce && Date.now() - note.at < OVERLAY_FRESH_MS;
}
function closeSelf(): void {
  if (framed) window.parent.postMessage({ chattrove: "close" }, "*");
  else window.close();
}

let counts: Record<Source, number> = zeroCounts();
let enabled = new Set<Source>(SOURCES);
let hits: Hit[] = [];
let selected = 0;
let loaded = false;
let semantic: SemanticStatus = { on: false, state: "off", done: 0, total: 0 };
let seq = 0;

function ask<T>(msg: Msg): Promise<T | undefined> {
  return chrome.runtime.sendMessage(msg).catch(() => undefined) as Promise<T | undefined>;
}

async function run(): Promise<void> {
  const mine = ++seq;
  const sources = [...enabled];
  const reply = await ask<QueryReply>({ type: "engine.query", q: q.value, sources, limit: 40 });
  if (mine !== seq || !reply) return;
  counts = reply.counts;
  semantic = reply.semantic;
  hits = reply.hits;
  selected = 0;
  loaded = true;
  renderChips();
  render();
  showPreview();
  showStatus();

  // Second pass, by meaning: conversations about the same thing that do not contain the words typed.
  if (!semantic.on || q.value.trim().length < 2) return;
  const more = await ask<{ hits: Hit[] }>({ type: "engine.semantic", q: q.value, sources, exclude: hits.map((h) => h.id), limit: 3 });
  if (mine !== seq || !more?.hits.length) return;
  hits = hits.concat(more.hits);
  render();
}

function renderChips(): void {
  chips.replaceChildren();
  for (const s of SOURCES) {
    if (counts[s] === 0) continue;
    const b = el("button", "chip");
    b.type = "button";
    b.dataset.source = s;
    b.title = SOURCE_LABEL[s];
    b.setAttribute("aria-pressed", String(enabled.has(s)));
    b.append(el("span", "dot"), el("span", "name", SOURCE_LABEL[s]), el("span", "n", String(counts[s])));
    b.onclick = () => {
      if (enabled.has(s)) enabled.delete(s);
      else enabled.add(s);
      if (enabled.size === 0) enabled = new Set(SOURCES);
      void run();
      q.focus();
    };
    chips.append(b);
  }
}

let firstPaint = true;

type SyncState = { state: string; done: number; total: number; at: number; saved?: number; error?: string };
const syncStates = async (): Promise<Partial<Record<Source, SyncState>>> => {
  const web = WEB_SOURCES();
  const stored = await chrome.storage.local.get(web.map((s) => `sync:${s}`));
  const out: Partial<Record<Source, SyncState>> = {};
  for (const s of web) if (stored[`sync:${s}`]) out[s] = stored[`sync:${s}`] as SyncState;
  return out;
};
// A "running" record older than two minutes belongs to a tab that was closed mid-sync.
const isRunning = (st?: SyncState) => st?.state === "running" && Date.now() - st.at < 120_000;

/** First run: one row per site, saying whether it has been opened, how far its sync is, or what went wrong. */
async function renderOnboarding(): Promise<void> {
  const states = await syncStates();
  const box = el("div", "empty");
  box.append(el("h2", undefined, t("popupEmptyTitle")));
  const list = el("div", "onboard");
  for (const s of WEB_SOURCES()) {
    const st = states[s];
    const row = el("div", "site");
    row.dataset.source = s;
    const mid = el("div");
    const state = el("div", "state");
    if (isRunning(st)) {
      state.textContent = t("onboardSyncing", { done: st!.done, total: st!.total || "…" });
      const bar = el("div", "bar");
      const fill = el("i");
      fill.style.width = `${st!.total ? Math.round((100 * st!.done) / st!.total) : 4}%`;
      bar.append(fill);
      mid.append(state, bar);
    } else {
      if (st?.state === "done") {
        state.textContent = t("onboardDone", { n: counts[s] });
        state.classList.add("ok");
      } else if (st?.state === "error") {
        state.textContent = t("onboardFailed", { error: st.error ?? "?" });
        state.classList.add("bad");
      } else state.textContent = t("onboardIdle");
      mid.append(state);
    }
    const a = el("a", undefined, t("onboardOpen"));
    a.href = SITE[s]!.home;
    a.target = "_blank";
    row.append(tile(s), el("span", "name", SOURCE_LABEL[s]), mid, a);
    list.append(row);
  }
  box.append(list, el("p", undefined, t("popupEmptyHelp")));
  resultsEl.replaceChildren(box);
}

function render(): void {
  resultsEl.replaceChildren();
  if (!loaded) return;
  const total = SOURCES.reduce((n, s) => n + counts[s], 0);
  cols.classList.toggle("single", total === 0 || hits.length === 0);
  if (total === 0) {
    void renderOnboarding();
    return;
  }
  if (hits.length === 0) {
    resultsEl.append(el("div", "empty", t("noResults")));
    return;
  }
  resultsEl.classList.toggle("fresh", firstPaint);
  firstPaint = false;
  let dividerShown = false;
  if (!hits[0].semantic) resultsEl.append(el("div", "section", q.value.trim() ? t("resultsN", { n: hits.filter((h) => !h.semantic).length }) : t("recent")));
  hits.forEach((h, i) => {
    if (h.semantic && !dividerShown) {
      dividerShown = true;
      resultsEl.append(el("div", "divider", t("byMeaning")));
    }
    const li = el("li");
    li.dataset.source = h.source;
    li.dataset.i = String(i);
    li.style.setProperty("--i", String(i));
    li.setAttribute("aria-selected", String(i === selected));
    const body = el("div", "r-body");
    const head = el("div", "r-head");
    const meta = el("span", "r-meta");
    meta.append(el("span", "r-src", SOURCE_LABEL[h.source]));
    if (h.project) meta.append(" · " + h.project.replace(/^.*[\\/]/, ""));
    meta.append(" · " + fmtShort(h.updatedAt));
    head.append(el("span", "r-title", h.title || "(untitled)"), meta);
    body.append(head);
    if (h.snippet) {
      const snip = el("div", "r-snip");
      const text = h.snippet.text.replace(/\s+/g, " ");
      appendMarked(snip, text, collapse(h.snippet.text, h.snippet.highlights, text));
      body.append(snip);
    }
    li.append(tile(h.source), body, el("span", "r-go", "↵"));
    li.onclick = (e) => void open(i, e.metaKey || e.ctrlKey);
    resultsEl.append(li);
  });
}

/** The snippet is shown with whitespace runs collapsed; find the same highlighted words in the collapsed text. */
function collapse(original: string, ranges: [number, number][], collapsed: string): [number, number][] {
  const lower = fold(collapsed);
  const terms = [...new Set(ranges.map(([a, b]) => fold(original.slice(a, b).replace(/\s+/g, " "))).filter(Boolean))];
  const out: [number, number][] = [];
  for (const term of terms) {
    for (let from = 0; ; ) {
      const i = lower.indexOf(term, from);
      if (i < 0) break;
      out.push([i, i + term.length]);
      from = i + term.length;
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.filter((r, i) => i === 0 || r[0] >= out[i - 1][1]);
}

function move(delta: number): void {
  if (hits.length === 0) return;
  selected = Math.max(0, Math.min(hits.length - 1, selected + delta));
  for (const li of resultsEl.querySelectorAll<HTMLElement>("li[data-i]")) {
    const on = Number(li.dataset.i) === selected;
    li.setAttribute("aria-selected", String(on));
    if (on) li.scrollIntoView({ block: "nearest" });
  }
  showPreview();
}

// ---------- preview of the selected conversation ----------

const PREVIEW_CHARS = 900;
let previewSeq = 0;
let previewTimer: ReturnType<typeof setTimeout> | undefined;

function showPreview(): void {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => void renderPreview(), 40);
}

/** A long message is cut around its first highlighted word. */
function excerpt(text: string, terms: string[]): string {
  if (text.length <= PREVIEW_CHARS) return text;
  const first = terms.length ? highlightRanges(fold(text), terms)[0]?.[0] ?? 0 : 0;
  const from = Math.max(0, Math.min(first - 200, text.length - PREVIEW_CHARS));
  return (from > 0 ? "…" : "") + text.slice(from, from + PREVIEW_CHARS) + (from + PREVIEW_CHARS < text.length ? "…" : "");
}

async function renderPreview(): Promise<void> {
  const mine = ++previewSeq;
  const h = hits[selected];
  if (!h) {
    previewEl.replaceChildren();
    return;
  }
  const [c] = (await getConversations([h.id])) as (Conversation | undefined)[];
  if (mine !== previewSeq) return;
  const head = el("div", "p-head");
  const names = el("div");
  names.style.minWidth = "0";
  names.append(el("div", "p-title", h.title || "(untitled)"), el("div", "p-meta", [SOURCE_LABEL[h.source], h.project?.replace(/^.*[\\/]/, ""), fmtShort(h.updatedAt), c ? t("messagesN", { n: c.messages.length }) : ""].filter(Boolean).join(" · ")));
  head.append(tile(h.source), names);
  const body = el("div", "p-body");
  body.dataset.source = h.source;
  if (!c || c.messages.length === 0) body.append(el("div", "p-empty", t("handoffEmpty")));
  else {
    const terms = h.semantic ? [] : parseQuery(q.value);
    const hit = h.snippet?.messageIndex ?? -1;
    // The matching message with what led to it and what came next; without a match, the start of the conversation.
    const from = hit >= 0 ? Math.max(0, hit - 2) : 0;
    const to = Math.min(c.messages.length, hit >= 0 ? hit + 3 : 5);
    if (from > 0) body.append(el("div", "gap", t("earlierN", { n: from })));
    let target: HTMLElement | null = null;
    for (let i = from; i < to; i++) {
      const m = c.messages[i];
      const box = el("div", `msg ${m.role}`);
      const text = excerpt(m.text, terms);
      const mb = el("div", "body");
      if (m.role === "assistant") {
        mb.classList.add("md");
        renderMarkdown(mb, text, terms);
      } else appendMarked(mb, text, terms.length ? highlightRanges(fold(text), terms) : []);
      box.append(mb);
      if (i === hit) {
        box.classList.add("hit");
        target = box;
      }
      body.append(box);
    }
    if (to < c.messages.length) body.append(el("div", "gap", t("laterN", { n: c.messages.length - to })));
    previewEl.replaceChildren(head, body);
    if (target) body.scrollTop = Math.max(0, target.offsetTop - body.offsetTop - 60);
    return;
  }
  previewEl.replaceChildren(head, body);
}

/** Focuses the tab that already shows this URL, or opens a new one. */
async function goTo(source: Source, url: string): Promise<void> {
  const site = SITE[source];
  const tabs = site ? await chrome.tabs.query({ url: site.match }) : [];
  const existing = tabs.find((x) => x.url?.split(/[?#]/)[0] === url);
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
  closeSelf();
}

async function open(i: number, inLibrary: boolean): Promise<void> {
  const h = hits[i];
  if (!h) return;
  const cmd = resumeCommand(h);
  if (inLibrary || (!h.url && !cmd)) {
    const hash = new URLSearchParams({ id: h.id, q: h.semantic ? "" : q.value }).toString();
    await chrome.tabs.create({ url: chrome.runtime.getURL("ui/search.html") + "#" + hash });
    closeSelf();
    return;
  }
  if (cmd) {
    await navigator.clipboard.writeText(cmd);
    statusEl.textContent = t("copiedCmd", { cmd });
    return;
  }
  // Tell the page which message to scroll to once it has loaded.
  if (h.probes?.length) await chrome.storage.local.set({ jump: { source: h.source, nativeId: h.nativeId, probes: h.probes, at: Date.now() } });
  await goTo(h.source, h.url!);
}

/** Starts a new chat in another assistant with this conversation written into the message box (not sent). */
async function continueIn(i: number, target: Source): Promise<void> {
  const h = hits[i];
  const to = HANDOFF_TARGETS.find((x) => x.source === target);
  if (!h || !to) return;
  const [conv] = await getConversations([h.id]);
  if (!conv || conv.messages.length === 0) {
    statusEl.textContent = t("handoffEmpty");
    return;
  }
  const text = handoffBrief(conv, { earlier: await earlierOf(conv) });
  await navigator.clipboard.writeText(text).catch(() => {});
  await chrome.storage.local.set({ handoff: { target, text, at: Date.now() } });
  await chrome.tabs.create({ url: await onSyncedOrigin(target, to.url) });
  closeSelf();
}

/** The hand-offs behind this conversation, for the note. The chain is walked a link at a time, as the popup holds no library. */
async function earlierOf(conv: Conversation): Promise<{ title: string; asked: string }[]> {
  const known = new Map<string, Conversation>();
  let at: Conversation | undefined = conv;
  for (let hop = 0; at && hop < 5; hop++) {
    const ids = continuedFrom(at);
    const found = ids.length ? await getConversations(ids) : [];
    for (const c of found) known.set(c.id, c);
    at = found[0];
  }
  return lineage(conv, (id) => known.get(id));
}

/** Adds the essentials of this conversation to the chat on the page under the panel, as background. Not sent. */
async function insertHere(i: number): Promise<void> {
  const h = hits[i];
  if (!h || !framed) return;
  const [conv] = await getConversations([h.id]);
  if (!conv || conv.messages.length === 0) {
    statusEl.textContent = t("handoffEmpty");
    return;
  }
  const text = handoffBrief(conv, { mode: "background", maxChars: 8000 });
  await navigator.clipboard.writeText(text).catch(() => {});
  window.parent.postMessage({ chattrove: "insert", text, copied: t("insertCopied") }, "*");
}

// ---------- status line ----------

const syncbar = $("syncbar");

async function showStatus(): Promise<void> {
  const states = await syncStates();
  const running: string[] = [];
  const failed: string[] = [];
  let done = 0;
  let total = 0;
  for (const s of WEB_SOURCES()) {
    const st = states[s];
    if (isRunning(st)) {
      running.push(`${SOURCE_LABEL[s]} ${st!.done}/${st!.total || "…"}`);
      done += st!.done;
      total += st!.total;
    }
    if (st?.state === "error") failed.push(SOURCE_LABEL[s]);
  }
  // A thin line under the search box while history is coming in.
  syncbar.hidden = running.length === 0;
  (syncbar.firstElementChild as HTMLElement).style.width = `${total ? Math.max(4, Math.round((100 * done) / total)) : 4}%`;
  if (SOURCES.every((s) => counts[s] === 0) && loaded) void renderOnboarding();
  statusEl.classList.toggle("warn", failed.length > 0);
  if (failed.length) statusEl.textContent = t("popupSyncFailed", { what: failed.join(", ") });
  else if (running.length) statusEl.textContent = t("popupSyncing", { what: running.join(" · ") });
  else if (semantic.on && semantic.state === "loading") statusEl.textContent = t("semanticLoading", { pct: semantic.total ? Math.round((100 * semantic.done) / semantic.total) : 0 });
  else if (semantic.on && semantic.state === "indexing") statusEl.textContent = t("semanticIndexing", { done: semantic.done, total: semantic.total });
  else statusEl.textContent = "";
}

chrome.runtime.onMessage.addListener((msg: Msg) => {
  if (msg.type === "progress") {
    void showStatus();
    if (msg.state === "done") void run();
  } else if (msg.type === "engine.status") {
    semantic = msg.status;
    void showStatus();
  }
});

// ---------- wiring ----------

document.documentElement.lang = locale;
q.placeholder = t("placeholder");
$("library").textContent = t("library");
$("keys").append(keyHint(["↵"], t("keyOpen")), keyHint([/Mac/.test(navigator.platform) ? "⌘" : "Ctrl", "↵"], t("keyRead")), keyHint(["Alt", `1–${HANDOFF_TARGETS.length}`], t("keyContinue")));

let typing: ReturnType<typeof setTimeout> | undefined;
q.addEventListener("input", () => {
  clearTimeout(typing);
  typing = setTimeout(() => void run(), 60);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && framed) {
    e.preventDefault();
    closeSelf();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    move(1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    move(-1);
  } else if (e.key === "Enter" && e.shiftKey && framed) {
    e.preventDefault();
    void insertHere(selected);
  } else if (e.key === "Enter") {
    e.preventDefault();
    void open(selected, e.metaKey || e.ctrlKey);
  } else if (e.altKey && /^Digit[1-9]$/.test(e.code) && Number(e.code.slice(5)) <= HANDOFF_TARGETS.length) {
    e.preventDefault();
    void continueIn(selected, HANDOFF_TARGETS[Number(e.code.slice(5)) - 1].source);
  }
});

void admitted().then((ok) => {
  if (!ok) return;
  document.documentElement.classList.remove("pending");
  if (framed) {
    $("esc").hidden = false;
    $("keys").children[1]?.after(keyHint(["⇧", "↵"], t("keyInsert")));
    window.parent.postMessage({ chattrove: "ready" }, "*");
    q.focus();
  }
  void ask({ type: "ensureEngine" }).then(() => run());
});
