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

/** The terminal command that reopens a coding session; null for web conversations. */
export function resumeCommand(c: { source: Source; nativeId: string }): string | null {
  if (c.source === "claude-code") return `claude --resume ${c.nativeId}`;
  if (c.source === "codex") return `codex resume ${c.nativeId}`;
  return null;
}
