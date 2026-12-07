import { locate } from "../../core/locate.ts";
import type { Source } from "../../core/types.ts";

/**
 * After the popup opens a conversation, scroll its page to the message that
 * matched and flash it. The popup leaves a note in storage; whichever tab shows
 * that conversation picks it up.
 */
export interface Jump {
  source: Source;
  nativeId: string;
  /** Squeezed probe strings, most specific first (see core/locate.ts). */
  probes: string[];
  at: number;
}

export const JUMP_KEY = "jump";
const FRESH_MS = 60_000;
const GIVE_UP_MS = 25_000;

const STYLE = `
@keyframes chattrove-glow {
  0% { box-shadow: 0 0 0 0 rgba(229, 138, 92, 0.55), 0 0 0 0 rgba(255, 224, 138, 0.5); }
  100% { box-shadow: 0 0 0 14px rgba(229, 138, 92, 0), 0 0 0 28px rgba(255, 224, 138, 0); }
}
.chattrove-hit { outline: 2px solid #e58a5c !important; outline-offset: 4px; border-radius: 8px;
  background-color: rgba(255, 224, 138, 0.32) !important; animation: chattrove-glow 1.1s ease-out 2;
  transition: background-color 1.2s ease, outline-color 1.2s ease; }
.chattrove-hit.chattrove-fade { background-color: transparent !important; outline-color: transparent !important; }
@media (prefers-reduced-motion: reduce) { .chattrove-hit { animation: none; } }`;

/** Climbs from an inline fragment (a bold word, a code span) to the paragraph or block that holds it. */
function block(el: HTMLElement): HTMLElement {
  let e = el;
  while (e.parentElement && getComputedStyle(e).display.startsWith("inline")) e = e.parentElement;
  return e;
}

function roots(): HTMLElement[] {
  // The conversation area first: the sidebar often repeats a chat's opening words as its title.
  const out: HTMLElement[] = [];
  for (const sel of ["main", "chat-window", '[role="main"]']) {
    const e = document.querySelector<HTMLElement>(sel);
    if (e && !out.includes(e)) out.push(e);
  }
  out.push(document.body);
  return out;
}

export function findOnPage(probes: string[]): { element: HTMLElement; probe: number } | null {
  let best: { element: HTMLElement; probe: number } | null = null;
  for (const root of roots()) {
    const hit = locate(root, probes);
    if (hit && (!best || hit.probe < best.probe)) best = { element: block(hit.element as HTMLElement), probe: hit.probe };
    if (best?.probe === 0) break;
  }
  return best;
}

function flash(el: HTMLElement): void {
  if (!document.getElementById("chattrove-style")) {
    const style = document.createElement("style");
    style.id = "chattrove-style";
    style.textContent = STYLE;
    document.head.append(style);
  }
  el.classList.add("chattrove-hit");
  el.scrollIntoView({ block: "center", behavior: "auto" });
  // Chat pages scroll to the newest message once they finish loading; go back to the hit after that.
  setTimeout(() => el.scrollIntoView({ block: "center", behavior: "auto" }), 900);
  setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 2200);
  setTimeout(() => el.classList.add("chattrove-fade"), 4500);
  setTimeout(() => el.classList.remove("chattrove-hit", "chattrove-fade"), 6000);
}

let busy = false;

/** The tallest scrollable element: the conversation pane. */
function scroller(): HTMLElement | null {
  let best: HTMLElement | null = null;
  for (const e of document.querySelectorAll<HTMLElement>("main *, body > div *")) {
    if (e.scrollHeight <= e.clientHeight + 200) continue;
    if (!/(auto|scroll)/.test(getComputedStyle(e).overflowY)) continue;
    if (!best || e.scrollHeight > best.scrollHeight) best = e;
  }
  return best;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sweep(pane: HTMLElement, probes: string[], strong: (p: number) => boolean, started: number): Promise<HTMLElement | null> {
  while (Date.now() - started < GIVE_UP_MS) {
    const hit = findOnPage(probes);
    if (hit && strong(hit.probe)) return hit.element;
    if (pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2) return null;
    pane.scrollTop += Math.max(200, pane.clientHeight * 0.8);
    await sleep(350);
  }
  return null;
}

/**
 * Looks for the message until it is found or time runs out. Some chat pages
 * only render the latest messages until the reader scrolls up, so after a
 * short wait this scrolls the conversation to its top to make the page load
 * the rest, and looks again.
 */
async function seek(probes: string[]): Promise<HTMLElement | null> {
  const started = Date.now();
  // A probe counts as strong unless it is the bare term at the end of the list.
  const strong = (p: number) => probes.length === 1 || p < probes.length - 1;
  let weak: HTMLElement | null = null;
  let lastHeight = -1;
  while (Date.now() - started < GIVE_UP_MS) {
    const hit = findOnPage(probes);
    if (hit && strong(hit.probe)) return hit.element;
    if (hit) weak = hit.element;
    if (Date.now() - started > 2500) {
      const pane = scroller();
      if (pane) {
        // Height no longer growing after a scroll to the top: everything is rendered, a strong match will not appear.
        if (pane.scrollTop === 0 && pane.scrollHeight === lastHeight && Date.now() - started > 6000) {
          // Some pages only keep the messages near the viewport in the document. Walk down the conversation a screen at a time.
          return (await sweep(pane, probes, strong, started)) ?? weak;
        }
        lastHeight = pane.scrollHeight;
        pane.scrollTop = 0;
      } else if (Date.now() - started > 6000) break;
    }
    await sleep(500);
  }
  return weak;
}

async function tryJump(source: Source): Promise<void> {
  if (busy) return;
  const jump = (await chrome.storage.local.get(JUMP_KEY))[JUMP_KEY] as Jump | undefined;
  if (!jump || jump.source !== source || Date.now() - jump.at > FRESH_MS) return;
  if (!location.href.includes(jump.nativeId)) return;
  busy = true;
  try {
    await chrome.storage.local.remove(JUMP_KEY);
    const el = await seek(jump.probes);
    if (el) flash(el);
  } finally {
    busy = false;
  }
}

export function installJump(source: Source): void {
  void tryJump(source);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[JUMP_KEY]?.newValue) void tryJump(source);
  });
}
