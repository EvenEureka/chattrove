import { HANDOFF_TARGETS, handoffPrompt } from "../../core/handoff.ts";
import { type Source, SOURCE_LABEL, SOURCES, zeroCounts } from "../../core/types.ts";
import { getConversations } from "../db.ts";
import { type Hit, type Msg, type QueryReply, type SemanticStatus, SITE, WEB_SOURCES } from "../messages.ts";
import { appendMarked, el, fmtShort, keyHint, onSyncedOrigin, resumeCommand, tile } from "./common.ts";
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

function render(): void {
  resultsEl.replaceChildren();
  if (!loaded) return;
  const total = SOURCES.reduce((n, s) => n + counts[s], 0);
  if (total === 0) {
    const box = el("div", "empty");
    box.append(el("h2", undefined, t("popupEmptyTitle")));
    for (const s of WEB_SOURCES()) {
      const p = el("p");
      const a = el("a", undefined, SITE[s]!.home.replace(/^https:\/\//, "").replace(/\/.*$/, ""));
      a.href = SITE[s]!.home;
      a.target = "_blank";
      p.append(SOURCE_LABEL[s] + " · ", a);
      box.append(p);
    }
    box.append(el("p", undefined, t("popupEmptyHelp")));
    resultsEl.append(box);
    return;
  }
  if (hits.length === 0) {
    resultsEl.append(el("div", "empty", t("noResults")));
    return;
  }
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
  const lower = collapsed.toLowerCase();
  const terms = [...new Set(ranges.map(([a, b]) => original.slice(a, b).replace(/\s+/g, " ").toLowerCase()).filter(Boolean))];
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
  window.close();
}

async function open(i: number, inLibrary: boolean): Promise<void> {
  const h = hits[i];
  if (!h) return;
  const cmd = resumeCommand(h);
  if (inLibrary || (!h.url && !cmd)) {
    const hash = new URLSearchParams({ id: h.id, q: h.semantic ? "" : q.value }).toString();
    await chrome.tabs.create({ url: chrome.runtime.getURL("ui/search.html") + "#" + hash });
    window.close();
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
  const text = handoffPrompt(conv);
  await navigator.clipboard.writeText(text).catch(() => {});
  await chrome.storage.local.set({ handoff: { target, text, at: Date.now() } });
  await chrome.tabs.create({ url: await onSyncedOrigin(target, to.url) });
  window.close();
}

// ---------- status line ----------

async function showStatus(): Promise<void> {
  const web = WEB_SOURCES();
  const stored = await chrome.storage.local.get(web.map((s) => `sync:${s}`));
  const running: string[] = [];
  const failed: string[] = [];
  for (const s of web) {
    const st = stored[`sync:${s}`] as { state: string; done: number; total: number; at: number } | undefined;
    // A "running" record older than two minutes belongs to a tab that was closed mid-sync.
    if (st?.state === "running" && Date.now() - st.at < 120_000) running.push(`${SOURCE_LABEL[s]} ${st.done}/${st.total || "…"}`);
    if (st?.state === "error") failed.push(SOURCE_LABEL[s]);
  }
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
  if (e.key === "ArrowDown") {
    e.preventDefault();
    move(1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    move(-1);
  } else if (e.key === "Enter") {
    e.preventDefault();
    void open(selected, e.metaKey || e.ctrlKey);
  } else if (e.altKey && /^Digit[1-9]$/.test(e.code) && Number(e.code.slice(5)) <= HANDOFF_TARGETS.length) {
    e.preventDefault();
    void continueIn(selected, HANDOFF_TARGETS[Number(e.code.slice(5)) - 1].source);
  }
});

void ask({ type: "ensureEngine" }).then(() => run());
