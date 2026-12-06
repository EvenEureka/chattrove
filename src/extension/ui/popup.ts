import { probesFor } from "../../core/locate.ts";
import { buildIndex, parseQuery, search, type SearchIndex, type SearchResult } from "../../core/search.ts";
import { type Conversation, type Source, SOURCE_LABEL, SOURCES } from "../../core/types.ts";
import { allConversations } from "../db.ts";
import { type Msg, SITE } from "../messages.ts";
import { appendMarked, el, fmtDate, resumeCommand } from "./common.ts";
import { locale, t } from "./i18n.ts";

/**
 * The popup: type, arrow keys, Enter. Enter goes back to the original
 * conversation (or copies the resume command of a coding session);
 * Ctrl/Cmd+Enter opens it in the library page to read in full.
 */
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = $<HTMLInputElement>("q");
const resultsEl = $("results");
const chips = $("chips");
const statusEl = $("status");

let index: SearchIndex = buildIndex([]);
let counts: Record<Source, number> = { chatgpt: 0, claude: 0, gemini: 0, "claude-code": 0, codex: 0 };
let enabled = new Set<Source>(SOURCES);
let results: SearchResult[] = [];
let selected = 0;
let loaded = false;

async function reload(): Promise<void> {
  const all = await allConversations();
  counts = { chatgpt: 0, claude: 0, gemini: 0, "claude-code": 0, codex: 0 };
  for (const c of all) counts[c.source]++;
  index = buildIndex(all);
  loaded = true;
  renderChips();
  run();
}

function run(): void {
  results = search(index, q.value, { sources: [...enabled], limit: 40 });
  selected = 0;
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
      renderChips();
      run();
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
    for (const s of ["chatgpt", "claude", "gemini"] as Source[]) {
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
  if (results.length === 0) {
    resultsEl.append(el("div", "empty", t("noResults")));
    return;
  }
  results.forEach((r, i) => {
    const c = r.conversation;
    const li = el("li");
    li.dataset.source = c.source;
    li.setAttribute("aria-selected", String(i === selected));
    const head = el("div", "r-head");
    head.append(el("span", "r-src", SOURCE_LABEL[c.source]), el("span", "r-title", c.title || "(untitled)"), el("span", "r-meta", fmtDate(c.updatedAt)));
    li.append(head);
    if (r.snippet) {
      const snip = el("div", "r-snip");
      const text = r.snippet.text.replace(/\s+/g, " ");
      appendMarked(snip, text, collapse(r.snippet.text, r.snippet.highlights, text));
      li.append(snip);
    } else if (c.messages.length) {
      li.append(el("div", "r-snip", c.messages[0].text.slice(0, 160).replace(/\s+/g, " ")));
    }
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
  if (results.length === 0) return;
  selected = Math.max(0, Math.min(results.length - 1, selected + delta));
  [...resultsEl.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === selected)));
  resultsEl.children[selected]?.scrollIntoView({ block: "nearest" });
}

/** Focuses the tab that already shows this conversation, or opens a new one. */
async function goTo(c: Conversation): Promise<void> {
  const site = SITE[c.source];
  if (c.url && site) {
    const tabs = await chrome.tabs.query({ url: site.match });
    const existing = tabs.find((x) => x.url?.split(/[?#]/)[0] === c.url);
    if (existing?.id !== undefined) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId !== undefined) await chrome.windows.update(existing.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url: c.url });
    }
    window.close();
  }
}

async function open(i: number, inLibrary: boolean): Promise<void> {
  const r = results[i];
  if (!r) return;
  const c = r.conversation;
  const cmd = resumeCommand(c);
  if (inLibrary || (!c.url && !cmd)) {
    const hash = new URLSearchParams({ id: c.id, q: q.value }).toString();
    await chrome.tabs.create({ url: chrome.runtime.getURL("ui/search.html") + "#" + hash });
    window.close();
    return;
  }
  if (cmd) {
    await navigator.clipboard.writeText(cmd);
    statusEl.textContent = t("copiedCmd", { cmd });
    return;
  }
  if (r.snippet) {
    // Tell the page which message to scroll to once it has loaded.
    const probes = probesFor(c.messages[r.snippet.messageIndex].text, parseQuery(q.value));
    await chrome.storage.local.set({ jump: { source: c.source, nativeId: c.nativeId, probes, at: Date.now() } });
  }
  await goTo(c);
}

// ---------- sync status ----------

async function showStatus(): Promise<void> {
  const keys = (["chatgpt", "claude"] as Source[]).map((s) => `sync:${s}`);
  const stored = await chrome.storage.local.get(keys);
  const parts: string[] = [];
  for (const s of ["chatgpt", "claude"] as Source[]) {
    const st = stored[`sync:${s}`] as { state: string; done: number; total: number; at: number } | undefined;
    // A "running" record older than two minutes belongs to a tab that was closed mid-sync.
    if (st?.state === "running" && Date.now() - st.at < 120_000) parts.push(`${SOURCE_LABEL[s]} ${st.done}/${st.total || "…"}`);
  }
  statusEl.textContent = parts.length ? t("popupSyncing", { what: parts.join(" · ") }) : t("popupHint");
}

chrome.runtime.onMessage.addListener((msg: Msg) => {
  if (msg.type === "progress") {
    void showStatus();
    if (msg.state === "done") void reload();
  }
});

// ---------- wiring ----------

document.documentElement.lang = locale;
q.placeholder = t("placeholder");
$("library").textContent = t("library");

let typing: ReturnType<typeof setTimeout> | undefined;
q.addEventListener("input", () => {
  clearTimeout(typing);
  typing = setTimeout(run, 60);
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
  }
});

void showStatus();
void reload();
