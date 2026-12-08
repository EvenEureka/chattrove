import { type Chains, chains, HANDOFF_TARGETS, handoffBrief, lineage } from "../../core/handoff.ts";
import { importText } from "../../core/importer.ts";
import { buildIndex, fold, highlightRanges, parseQuery, search, type SearchIndex, type SearchResult } from "../../core/search.ts";
import { type Conversation, type Source, SOURCE_LABEL, SOURCES, zeroCounts } from "../../core/types.ts";
import { allConversations, clearAll, putConversations } from "../db.ts";
import { type LocalLink, type LocalStatus, type Msg, type QueryReply, type SemanticStatus, SITE } from "../messages.ts";
import { markdownFiles, safeName, toMarkdown } from "../../core/markdown.ts";
import { heatmap, overview } from "../../core/stats.ts";
import { zipStore } from "../../core/zip.ts";
import { renderMarkdown } from "./md.ts";
import { mountReview } from "./review.ts";
import { ACCENTS, appendMarked, applyLook, el, fmtDate, fmtShort, getLook, MODES, onSyncedOrigin, resumeCommand, setLook, tile } from "./common.ts";
import { type Key, locale, t } from "./i18n.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = $<HTMLInputElement>("q");
const chips = $("chips");
const panel = $("panel");
const sourcesEl = $("sources");
const statusEl = $("status");
const resultsEl = $("results");
const detailEl = $("detail");

const LONG_MESSAGE = 6000;

let index: SearchIndex = buildIndex([]);
let counts: Record<Source, number> = zeroCounts();
let enabled = new Set<Source>(SOURCES);
let results: SearchResult[] = [];
let selected = -1;
let library: Conversation[] = [];
let links: Chains = { from: new Map(), to: new Map() };

applyLook();

// ---------- data ----------

async function reload(): Promise<void> {
  const all = await allConversations();
  library = all;
  links = chains(all);
  counts = zeroCounts();
  for (const c of all) counts[c.source]++;
  index = buildIndex(all);
  renderChips();
  runSearch();
  review.refresh();
}

let reloadTimer: ReturnType<typeof setTimeout> | undefined;
function reloadSoon(): void {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => void reload(), 400);
}

// ---------- search ----------

function runSearch(): void {
  const keep = selected >= 0 ? results[selected]?.conversation.id : undefined;
  results = search(index, q.value, { sources: [...enabled], limit: 100 });
  selected = keep ? results.findIndex((r) => r.conversation.id === keep) : -1;
  renderResults();
  renderDetail(selected >= 0 ? results[selected] : null);
}

function renderChips(): void {
  chips.replaceChildren();
  for (const s of SOURCES) {
    const b = el("button", "chip");
    b.type = "button";
    b.dataset.source = s;
    b.setAttribute("aria-pressed", String(enabled.has(s)));
    b.append(el("span", "dot"), el("span", undefined, SOURCE_LABEL[s]), el("span", "n", String(counts[s])));
    b.onclick = () => {
      if (enabled.has(s)) enabled.delete(s);
      else enabled.add(s);
      if (enabled.size === 0) enabled = new Set(SOURCES);
      renderChips();
      runSearch();
    };
    chips.append(b);
  }
}

let firstPaint = true;

function renderResults(): void {
  resultsEl.replaceChildren();
  resultsEl.classList.toggle("fresh", firstPaint);
  const total = SOURCES.reduce((n, s) => n + counts[s], 0);
  if (total > 0) firstPaint = false;
  if (total === 0) {
    const box = el("div", "empty");
    box.append(el("h2", undefined, t("welcomeTitle")));
    const ol = el("ol");
    for (const k of ["welcome1", "welcome2", "welcome3"] as Key[]) ol.append(el("li", undefined, t(k)));
    box.append(ol);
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
    li.style.setProperty("--i", String(i));
    li.setAttribute("aria-selected", String(i === selected));
    const body = el("div", "r-body");
    const head = el("div", "r-head");
    head.append(el("span", "r-title", c.title || "(untitled)"), el("span", "r-meta", fmtShort(c.updatedAt)));
    body.append(head);
    const sub = el("div", "r-meta");
    sub.append(el("span", "r-src", SOURCE_LABEL[c.source]));
    if (c.project) sub.append(" · " + c.project.replace(/^.*[\\/]/, ""));
    if (r.matchedMessages > 1) sub.append(" · " + t("hits", { n: r.matchedMessages }));
    body.append(sub);
    if (r.snippet) {
      const snip = el("div", "r-snip");
      appendMarked(snip, r.snippet.text.replace(/\s+/g, " "), collapseRanges(r.snippet.text, r.snippet.highlights));
      body.append(snip);
    } else if (c.messages.length) {
      body.append(el("div", "r-snip", c.messages[0].text.slice(0, 160).replace(/\s+/g, " ")));
    }
    li.append(tile(c.source), body);
    li.onclick = () => select(i);
    resultsEl.append(li);
  });
}

/** Snippet text is shown with whitespace runs collapsed; shift highlight ranges to match. */
function collapseRanges(text: string, ranges: [number, number][]): [number, number][] {
  const lower = fold(text.replace(/\s+/g, " "));
  const terms = ranges.map(([a, b]) => fold(text.slice(a, b).replace(/\s+/g, " "))).filter(Boolean);
  return highlightRanges(lower, [...new Set(terms)]);
}

function select(i: number): void {
  if (i < 0 || i >= results.length) return;
  selected = i;
  [...resultsEl.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === i)));
  resultsEl.children[i]?.scrollIntoView({ block: "nearest" });
  renderDetail(results[i]);
}

// ---------- detail ----------

let overviewOf: Conversation[] | null = null;

function renderDetail(r: SearchResult | null): void {
  // A review in progress keeps the reader until a conversation is picked.
  if (!r && review.isOpen()) return;
  review.close();
  if (!r) {
    // Typing must not redraw the overview: it only changes when the library does.
    if (overviewOf === library && detailEl.querySelector(".overview")) return;
    detailEl.replaceChildren();
    overviewOf = library;
    if (library.length) renderOverview();
    return;
  }
  detailEl.replaceChildren();
  const c = r.conversation;
  const terms = parseQuery(q.value);
  detailEl.dataset.source = c.source;
  const headEl = el("div", "d-head");
  headEl.append(el("h1", "d-title", c.title || "(untitled)"));
  const thread = el("div", "thread");

  const meta = el("div", "d-meta");
  meta.dataset.source = c.source;
  const pill = el("span", "pill");
  pill.append(el("span", "dot"), SOURCE_LABEL[c.source]);
  meta.append(pill, el("span", undefined, fmtDate(c.updatedAt)));
  if (c.project) meta.append(el("span", undefined, c.project));
  meta.append(el("span", "spacer"));
  if (c.url) {
    const a = el("a", "primary", t("openOriginal") + " ↗");
    a.href = c.url;
    a.target = "_blank";
    a.rel = "noreferrer";
    meta.append(a);
  }
  const cmd = resumeCommand(c);
  if (cmd) {
    const wrap = el("span", "cmd");
    const copy = el("button", undefined, t("copy"));
    copy.type = "button";
    copy.onclick = async () => {
      await navigator.clipboard.writeText(cmd);
      copy.textContent = t("copied");
      setTimeout(() => (copy.textContent = t("copy")), 1200);
    };
    wrap.append(el("code", undefined, cmd), copy);
    meta.append(wrap);
  }
  if (c.messages.length) {
    const save = el("button", undefined, t("exportMd"));
    save.type = "button";
    save.onclick = () => download(`${safeName(c.title)}.md`, toMarkdown(c, t("you")), "text/markdown");
    meta.append(save);
  }
  if (c.messages.length) {
    const wrap = el("span", "handoff");
    wrap.append(t("continueIn"));
    for (const target of HANDOFF_TARGETS) {
      if (target.source === c.source) continue;
      const b = el("button", undefined, SOURCE_LABEL[target.source]);
      b.type = "button";
      b.onclick = async () => {
        const text = handoffBrief(c, { earlier: lineage(c, (id) => library.find((x) => x.id === id)) });
        await navigator.clipboard.writeText(text).catch(() => {});
        await chrome.storage.local.set({ handoff: { target: target.source, text, at: Date.now() } });
        await chrome.tabs.create({ url: await onSyncedOrigin(target.source, target.url) });
      };
      wrap.append(b);
    }
    meta.append(wrap);
  }
  headEl.append(meta);
  // Where this conversation came from and where it went on, when it was handed between assistants.
  for (const [label, ids] of [[t("chainFrom"), links.from.get(c.id)], [t("chainTo"), links.to.get(c.id)]] as [string, string[] | undefined][]) {
    const known = (ids ?? []).map((id) => library.find((x) => x.id === id)).filter((x): x is Conversation => !!x);
    if (!known.length) continue;
    const row = el("div", "chain");
    row.append(el("span", "chain-label", label));
    for (const other of known) {
      const b = el("button", "chain-link");
      b.type = "button";
      b.dataset.source = other.source;
      b.append(tile(other.source), el("span", undefined, other.title || "(untitled)"));
      b.onclick = () => openById(other.id);
      row.append(b);
    }
    headEl.append(row);
  }
  const reviewId = review.idOf(c);
  if (reviewId) {
    const row = el("div", "chain");
    const b = el("button", "chain-link rv-open", t("rvBoard") + " →");
    b.type = "button";
    b.onclick = () => review.open(reviewId);
    row.append(b);
    headEl.append(row);
  }
  detailEl.append(headEl, thread);

  let target: HTMLElement | null = null;
  c.messages.forEach((m, i) => {
    const box = el("div", `msg ${m.role}`);
    const who = el("div", "who");
    if (m.role === "user") who.append(t("you"));
    else who.append(tile(c.source), SOURCE_LABEL[c.source]);
    box.append(who);
    const body = el("div", "body");
    const fill = (text: string) => {
      body.replaceChildren();
      // What you typed is shown as typed; an answer is shown formatted.
      if (m.role === "assistant") {
        body.classList.add("md");
        renderMarkdown(body, text, terms);
      } else appendMarked(body, text, terms.length ? highlightRanges(fold(text), terms) : []);
    };
    const isHit = r.snippet?.messageIndex === i;
    if (m.text.length > LONG_MESSAGE && !isHit) {
      fill(m.text.slice(0, LONG_MESSAGE) + "…");
      const more = el("button", "more", t("showAll"));
      more.type = "button";
      more.onclick = () => {
        fill(m.text);
        more.remove();
      };
      box.append(body, more);
    } else {
      fill(m.text);
      box.append(body);
    }
    if (isHit) {
      box.classList.add("hit");
      target = box;
    }
    thread.append(box);
  });
  if (target) {
    const mark = (target as HTMLElement).querySelector("mark") ?? target;
    (mark as HTMLElement).scrollIntoView({ block: "center" });
  } else {
    detailEl.scrollTop = 0;
  }
}

/** Shows a conversation whether or not the current search lists it. */
function openById(id: string): void {
  let i = results.findIndex((r) => r.conversation.id === id);
  if (i < 0) {
    q.value = "";
    enabled = new Set(SOURCES);
    renderChips();
    results = search(index, "", { sources: [...enabled], limit: 100 });
    i = results.findIndex((r) => r.conversation.id === id);
    if (i < 0) {
      const c = library.find((x) => x.id === id);
      if (!c) return;
      results.unshift({ conversation: c, score: 0, snippet: null, matchedMessages: 0 });
      i = 0;
    }
    selected = -1;
    renderResults();
  }
  select(i);
}

// ---------- export ----------

function download(name: string, data: string | Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = el("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Every conversation as a Markdown note, in one zip with a folder per assistant. */
function exportAll(): void {
  if (!library.length) return;
  const files = markdownFiles(library, t("you"));
  download(`chattrove-${new Date().toISOString().slice(0, 10)}.zip`, zipStore(files), "application/zip");
  statusEl.textContent = t("exportedAll", { n: files.length });
}

// ---------- overview ----------

/** Counts up to `n` over a third of a second. */
function countUp(target: HTMLElement, n: number): void {
  const fmt = new Intl.NumberFormat(locale);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || n < 10) {
    target.textContent = fmt.format(n);
    return;
  }
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / 500);
    target.textContent = fmt.format(Math.round(n * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** What the library holds, shown while no conversation is open. */
function renderOverview(): void {
  const o = overview(library);
  const box = el("div", "overview");
  box.append(el("h2", undefined, t("ovTitle")), el("p", "sub", t("ovSub")));

  const stats = el("div", "stats");
  for (const [n, label] of [[o.conversations, t("ovConversations")], [o.messages, t("ovMessages")], [o.activeDays, t("ovDays")]] as [number, string][]) {
    const card = el("div", "stat");
    const b = el("b");
    countUp(b, n);
    card.append(b, el("span", undefined, label));
    stats.append(card);
  }
  box.append(stats);

  box.append(el("h3", undefined, t("ovShare")));
  const share = el("div", "sharebar");
  const legend = el("div", "legend");
  for (const s of SOURCES) {
    if (!o.bySource[s]) continue;
    const part = el("i");
    part.dataset.source = s;
    part.style.flex = String(o.bySource[s]);
    part.title = `${SOURCE_LABEL[s]}: ${o.bySource[s]}`;
    share.append(part);
    const item = el("span");
    item.dataset.source = s;
    item.append(el("span", "dot"), SOURCE_LABEL[s], el("b", undefined, String(o.bySource[s])));
    legend.append(item);
  }
  box.append(share, legend);

  box.append(el("h3", undefined, t("ovHeat")));
  const heat = el("div", "heat");
  for (const week of heatmap(o.days, Date.now())) {
    const col = el("div", "col");
    for (const d of week) {
      const cell = el("i", d.future ? "future" : undefined);
      cell.dataset.l = String(d.level);
      cell.title = t("ovDayTip", { day: d.day, n: d.count });
      col.append(cell);
    }
    heat.append(col);
  }
  box.append(heat);
  if (o.busiest) box.append(el("div", "heat-note", t("ovBusiest", { day: o.busiest.day, n: o.busiest.count })));

  if (o.topics.length) {
    box.append(el("h3", undefined, t("ovTopics")));
    const topics = el("div", "topics");
    for (const { term, count } of o.topics) {
      const b = el("button", undefined, term);
      b.type = "button";
      b.append(el("span", "n", String(count)));
      b.onclick = () => {
        q.value = term;
        runSearch();
        q.focus();
      };
      topics.append(b);
    }
    box.append(topics);
  }
  detailEl.append(box);
  detailEl.scrollTop = 0;
}

// ---------- appearance ----------

async function renderLook(): Promise<void> {
  const look = await getLook();
  const modes = $("lookMode");
  modes.replaceChildren();
  for (const m of MODES) {
    const b = el("button", undefined, t(`mode_${m}` as Key));
    b.type = "button";
    b.setAttribute("aria-pressed", String(look.mode === m));
    b.onclick = async () => {
      await setLook({ ...look, mode: m });
      void renderLook();
    };
    modes.append(b);
  }
  const accents = $("lookAccent");
  accents.replaceChildren();
  const SW: Record<(typeof ACCENTS)[number], string> = { ember: "#c2572b", ocean: "#2563c9", forest: "#2f7d4f", violet: "#7a4fd0", graphite: "#45494f" };
  for (const a of ACCENTS) {
    const b = el("button", "swatch");
    b.type = "button";
    b.title = a;
    b.dataset.accent = a;
    b.style.setProperty("--sw", SW[a]);
    b.setAttribute("aria-pressed", String(look.accent === a));
    b.onclick = async () => {
      await setLook({ ...look, accent: a });
      void renderLook();
    };
    accents.append(b);
  }
}
$("lookTitle").textContent = t("lookTitle");
$("lookModeLabel").textContent = t("lookMode");
$("lookAccentLabel").textContent = t("lookAccent");
void renderLook();

// ---------- sources panel ----------

const syncButtons = new Map<Source, HTMLButtonElement>();

function renderSources(): void {
  sourcesEl.replaceChildren();
  for (const s of SOURCES) {
    const row = el("div", "source-row");
    row.dataset.source = s;
    row.append(el("span", "dot"), el("span", "name", SOURCE_LABEL[s]));
    const how: Key = SITE[s] ? "howApi" : "howCli";
    const howEl = el("span", "how", t(how));
    row.append(howEl);
    if (SITE[s]) {
      void chrome.storage.local.get(`sync:${s}`).then((v) => {
        const st = v[`sync:${s}`] as { state: string; at: number; error?: string } | undefined;
        if (!st) return;
        if (st.state === "error") {
          howEl.textContent = t("sourceFailed", { when: fmtDate(st.at), error: st.error ?? "?" });
          howEl.classList.add("failed");
        } else if (st.state === "done") howEl.textContent = t("sourceSynced", { when: new Date(st.at).toLocaleString(locale) });
      });
      const b = el("button", undefined, t("sync"));
      b.type = "button";
      b.onclick = () => void startSync(s);
      syncButtons.set(s, b);
      row.append(b);
    }
    sourcesEl.append(row);
  }
}

async function startSync(source: Source): Promise<void> {
  const site = SITE[source];
  if (!site) return;
  const name = SOURCE_LABEL[source];
  const tabs = await chrome.tabs.query({ url: site.match });
  const tab = tabs.find((x) => x.id !== undefined && x.status === "complete") ?? tabs[0];
  if (tab?.id !== undefined) {
    statusEl.textContent = t("listing", { site: name });
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "sync" } satisfies Msg);
      return;
    } catch {
      // The tab predates the extension, so no content script is in it; reload it and let auto-sync start.
      await chrome.storage.local.remove(`lastSync:${source}`);
      await chrome.tabs.reload(tab.id);
      statusEl.textContent = t("opened", { site: name });
      return;
    }
  }
  await chrome.storage.local.remove(`lastSync:${source}`);
  await chrome.tabs.create({ url: await onSyncedOrigin(source, site.home), active: false });
  statusEl.textContent = t("opened", { site: name });
}

chrome.runtime.onMessage.addListener((msg: Msg) => {
  if (msg.type === "changed") reloadSoon();
  else if (msg.type === "progress") {
    const site = SOURCE_LABEL[msg.source];
    const b = syncButtons.get(msg.source);
    if (b) b.disabled = msg.state === "running";
    if (msg.state !== "running") renderSources();
    if (msg.state === "running") statusEl.textContent = msg.total ? t("syncing", { site, done: msg.done, total: msg.total }) : t("listing", { site });
    else if (msg.state === "done") {
      statusEl.textContent = t("synced", { site, saved: msg.saved });
      reloadSoon();
    } else statusEl.textContent = t("syncError", { site, error: msg.error ?? "?" });
  }
});

// ---------- import ----------

async function readFile(file: File): Promise<string> {
  if (file.name.endsWith(".gz")) {
    const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
  }
  return file.text();
}

async function importFiles(files: File[]): Promise<void> {
  const lines: string[] = [];
  for (const file of files) {
    statusEl.textContent = t("importing", { name: file.name });
    try {
      const result = importText(file.name, await readFile(file));
      if (result.kind === "unknown") {
        lines.push(t("importUnknown", { name: file.name }));
        continue;
      }
      for (let i = 0; i < result.conversations.length; i += 200) {
        const part = result.conversations.slice(i, i + 200);
        await putConversations(part);
        chrome.runtime.sendMessage({ type: "changed", ids: part.map((x) => x.id) } satisfies Msg).catch(() => {});
      }
      lines.push(t("imported", { name: file.name, n: result.conversations.length }) + (result.skipped ? t("importSkipped", { n: result.skipped }) : ""));
    } catch (e) {
      lines.push(`${file.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  statusEl.textContent = lines.join(" · ");
  await reload();
}

// ---------- local sessions ----------

const localUrl = $<HTMLInputElement>("localUrl");
const localToken = $<HTMLInputElement>("localToken");
const localState = $("localState");
const localShare = $<HTMLInputElement>("localShare");

function showLocal(st: LocalStatus | null | undefined): void {
  localState.classList.toggle("failed", st?.state === "error");
  const when = st ? new Date(st.at).toLocaleTimeString(locale) : "";
  localState.textContent = !st
    ? t("localOff")
    : st.state === "done"
      ? t("localDone", { n: st.saved, when }) + (st.shared ? t("localShared", { n: st.shared }) : "")
      : st.state === "offline"
        ? t("localOffline", { when })
        : st.state === "error"
          ? t("localError", { error: st.error ?? "?" })
          : "…";
}

async function connectLocal(): Promise<void> {
  const link: LocalLink = { url: localUrl.value.trim() || "http://127.0.0.1:8765", token: localToken.value.trim(), share: localShare.checked };
  // A new address or token starts from the beginning.
  await chrome.storage.local.remove(["lastSync:local", "sync:local"]);
  await chrome.storage.local.set({ local: link });
  await chrome.storage.local.remove("shareQueue");
  if (link.share) await chrome.runtime.sendMessage({ type: "shareAll" } satisfies Msg).catch(() => null);
  localState.textContent = "…";
  showLocal((await chrome.runtime.sendMessage({ type: "pullLocal" } satisfies Msg).catch(() => null)) as LocalStatus | null);
}

void chrome.storage.local.get(["local", "sync:local"]).then((v) => {
  const link = v.local as LocalLink | undefined;
  if (link) {
    localUrl.value = link.url;
    localToken.value = link.token;
    localShare.checked = link.share === true;
  }
  showLocal(link ? (v["sync:local"] as LocalStatus | undefined) : null);
});
$("localTitle").textContent = t("localTitle");
localUrl.placeholder = t("localUrl");
localToken.placeholder = t("localToken");
$("localBtn").textContent = t("localConnect");
$("localHelp").textContent = t("localHelp");
$("localShareLabel").textContent = t("localShare");
$("localBtn").onclick = () => void connectLocal();

// ---------- review by several assistants ----------

const review = mountReview({
  detail: detailEl,
  library: () => library,
  sync: (source) => startSync(source),
  openConversation: (id) => {
    review.close();
    openById(id);
  },
});
$("reviewLabel").textContent = t("rvButton");
$("reviewBtn").onclick = () => {
  if (review.isOpen()) {
    review.close();
    renderDetail(null);
    return;
  }
  selected = -1;
  [...resultsEl.children].forEach((li) => li.setAttribute("aria-selected", "false"));
  review.open();
};

// ---------- wiring ----------

q.placeholder = t("placeholder");
$("manageLabel").textContent = t("manage");
$("sourcesTitle").textContent = t("settingsSources");
$("importLabel").textContent = t("import");
$("clear").textContent = t("clear");
$("exportAll").textContent = t("exportAll");
$("exportAll").onclick = exportAll;
$("importHelp").textContent = t("importHelp");
document.documentElement.lang = locale;

let typing: ReturnType<typeof setTimeout> | undefined;
q.addEventListener("input", () => {
  review.close();
  clearTimeout(typing);
  typing = setTimeout(runSearch, 80);
});
$("manage").onclick = () => {
  // The sources panel and a review do not share the page: opening one puts the other away.
  if (review.isOpen()) {
    review.close();
    renderDetail(null);
    panel.hidden = false;
  } else panel.hidden = !panel.hidden;
};
$<HTMLInputElement>("file").addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = "";
  if (files.length) void importFiles(files);
});
$("clear").onclick = async () => {
  if (!confirm(t("clearConfirm"))) return;
  await clearAll();
  chrome.runtime.sendMessage({ type: "changed" } satisfies Msg).catch(() => {});
  await reload();
};
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length) {
    panel.hidden = false;
    void importFiles(files);
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== q) {
    e.preventDefault();
    q.focus();
    q.select();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    select(Math.min(results.length - 1, selected + 1));
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    select(Math.max(0, selected - 1));
  } else if (e.key === "Enter" && document.activeElement === q && results.length) {
    select(selected < 0 ? 0 : selected);
  }
});

// ---------- search by meaning ----------

let semantic: SemanticStatus = { on: false, state: "off", done: 0, total: 0 };

function renderSemantic(): void {
  $("semanticBtn").textContent = semantic.on ? t("semanticOff") : t("semanticOn");
  const st = $("semanticState");
  if (!semantic.on) st.textContent = "";
  else if (semantic.state === "loading") st.textContent = t("semanticLoading", { pct: semantic.total ? Math.round((100 * semantic.done) / semantic.total) : 0 });
  else if (semantic.state === "indexing") st.textContent = t("semanticIndexing", { done: semantic.done, total: semantic.total });
  else if (semantic.state === "error") st.textContent = t("semanticError", { error: semantic.error ?? "?" });
  else st.textContent = t("semanticReady", { done: semantic.done });
}

$("semanticTitle").textContent = t("semanticTitle");
$("semanticHelp").textContent = t("semanticHelp");
$("semanticBtn").onclick = async () => {
  await chrome.runtime.sendMessage({ type: "ensureEngine" } satisfies Msg);
  const next = (await chrome.runtime.sendMessage({ type: "engine.setSemantic", on: !semantic.on } satisfies Msg)) as SemanticStatus | undefined;
  if (next) semantic = next;
  renderSemantic();
};
chrome.runtime.onMessage.addListener((msg: Msg) => {
  if (msg.type === "engine.status") {
    semantic = msg.status;
    renderSemantic();
  }
});
void chrome.runtime
  .sendMessage({ type: "ensureEngine" } satisfies Msg)
  .then(() => chrome.runtime.sendMessage({ type: "engine.query", q: "", sources: [], limit: 1 } satisfies Msg))
  .then((reply: QueryReply | undefined) => {
    if (reply) semantic = reply.semantic;
    renderSemantic();
  })
  .catch(() => renderSemantic());

renderSources();
void reload().then(() => {
  if (SOURCES.every((s) => counts[s] === 0)) panel.hidden = false;
  // The popup links here as #id=<conversation id>&q=<query> to read one conversation in full.
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.has("review")) return review.open(params.get("review") || undefined);
  const id = params.get("id");
  if (!id) return;
  q.value = params.get("q") ?? "";
  runSearch();
  let i = results.findIndex((r) => r.conversation.id === id);
  if (i < 0) {
    q.value = "";
    runSearch();
    i = results.findIndex((r) => r.conversation.id === id);
  }
  if (i >= 0) select(i);
});
