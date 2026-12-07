import type { Source } from "../../core/types.ts";
import { locale } from "./i18n.ts";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Appends `text` to `parent`, wrapping the given ranges in <mark>. Content is only ever set as text. */
export function appendMarked(parent: HTMLElement, text: string, ranges: [number, number][]): void {
  let at = 0;
  for (const [a, b] of ranges) {
    if (a > at) parent.append(text.slice(at, a));
    parent.append(el("mark", undefined, text.slice(a, b)));
    at = b;
  }
  if (at < text.length) parent.append(text.slice(at));
}

const dateFmt = new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" });
export const fmtDate = (ms: number) => (ms ? dateFmt.format(ms) : "");
const shortFmt = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
/** Like fmtDate, without the year when it is this year. */
export const fmtShort = (ms: number) => (!ms ? "" : new Date(ms).getFullYear() === new Date().getFullYear() ? shortFmt.format(ms) : dateFmt.format(ms));

/**
 * One glyph per assistant, drawn for ChatTrove on a 24-unit grid. They are our own shapes,
 * chosen to be told apart at a glance; none is a vendor's logo.
 */
const GLYPH: Record<Source, { d: string; fill?: boolean }> = {
  chatgpt: { d: "M12 3.2 19.6 7.6v8.8L12 20.8 4.4 16.4V7.6zM12 12v8.8M12 12l7.6-4.4M12 12 4.4 7.6" },
  claude: { d: "M12 3.5v17M4.6 7.75l14.8 8.5M19.4 7.75 4.6 16.25" },
  gemini: { d: "M12 3c.7 5.2 3.8 8.3 9 9-5.2.7-8.3 3.8-9 9-.7-5.2-3.8-8.3-9-9 5.2-.7 8.3-3.8 9-9z", fill: true },
  deepseek: { d: "M3 9.5c3-3.2 6-3.2 9 0s6 3.2 9 0M3 15.5c3-3.2 6-3.2 9 0s6 3.2 9 0" },
  kimi: { d: "M15.2 3.6a8.6 8.6 0 1 0 5.3 12.3 7 7 0 0 1-5.3-12.3z", fill: true },
  "claude-code": { d: "M4.5 7.5 9 12l-4.5 4.5M12.5 16.5h7" },
  codex: { d: "M9 6.5 3.5 12 9 17.5M15 6.5l5.5 5.5-5.5 5.5" },
};
const SVG = "http://www.w3.org/2000/svg";
/** A small coloured square that says which assistant a row is from. */
export function tile(source: Source): HTMLElement {
  const e = el("span", "tile");
  e.dataset.source = source;
  e.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", GLYPH[source].d);
  if (GLYPH[source].fill) path.setAttribute("class", "fill");
  svg.append(path);
  e.append(svg);
  return e;
}

// ---------- appearance ----------

export const MODES = ["system", "light", "dark"] as const;
export const ACCENTS = ["ember", "ocean", "forest", "violet", "graphite"] as const;
export interface Look {
  mode: (typeof MODES)[number];
  accent: (typeof ACCENTS)[number];
}
const LOOK_KEY = "look";
const DEFAULT_LOOK: Look = { mode: "system", accent: "ember" };

function paint(look: Look): void {
  document.documentElement.dataset.mode = look.mode;
  document.documentElement.dataset.accent = look.accent;
}
function valid(v: unknown): Look {
  const o = (v ?? {}) as Partial<Look>;
  return { mode: MODES.includes(o.mode as Look["mode"]) ? o.mode! : DEFAULT_LOOK.mode, accent: ACCENTS.includes(o.accent as Look["accent"]) ? o.accent! : DEFAULT_LOOK.accent };
}
/** Applies the chosen colours to this page and keeps them in step with the setting. */
export function applyLook(): void {
  // A copy in localStorage paints before the first frame; the setting itself lives in extension storage.
  try {
    paint(valid(JSON.parse(localStorage.getItem(LOOK_KEY) ?? "null")));
  } catch {
    paint(DEFAULT_LOOK);
  }
  const use = (v: unknown) => {
    const look = valid(v);
    paint(look);
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify(look));
    } catch {}
  };
  void chrome.storage.local.get(LOOK_KEY).then((v) => use(v[LOOK_KEY]));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[LOOK_KEY]) use(changes[LOOK_KEY].newValue);
  });
}
export async function getLook(): Promise<Look> {
  return valid((await chrome.storage.local.get(LOOK_KEY))[LOOK_KEY]);
}
export const setLook = (look: Look) => chrome.storage.local.set({ [LOOK_KEY]: look });

/** <kbd>key</kbd> label, for the row of key hints. */
export function keyHint(keys: string[], label: string): HTMLElement {
  const e = el("span", "key");
  for (const k of keys) e.append(el("kbd", undefined, k));
  e.append(label);
  return e;
}

/** The terminal command that reopens a coding session; null for web conversations. */
export function resumeCommand(c: { source: Source; nativeId: string }): string | null {
  if (c.source === "claude-code") return `claude --resume ${c.nativeId}`;
  if (c.source === "codex") return `codex resume ${c.nativeId}`;
  return null;
}

/** A site with more than one address (Kimi) opens on the one the user's history was last synced from. */
export async function onSyncedOrigin(source: Source, url: string): Promise<string> {
  const key = `origin:${source}`;
  const origin = (await chrome.storage.local.get(key))[key];
  return typeof origin === "string" && origin.startsWith("https://") ? origin + new URL(url).pathname : url;
}
