import type { Source } from "../../core/types.ts";

/**
 * "Continue in another assistant": the popup leaves the prepared text in
 * storage and opens a new chat here; this writes it into the message box.
 * It never presses send: the user reads it, adds their question, and sends.
 */
export interface Handoff {
  target: Source;
  text: string;
  at: number;
}

export const HANDOFF_KEY = "handoff";
const FRESH_MS = 60_000;
const GIVE_UP_MS = 25_000;

/** Message boxes of the supported sites, most specific first. */
const EDITORS = ["#prompt-textarea", '[data-testid="chat-input"]', "rich-textarea .ql-editor", 'div.ProseMirror[contenteditable="true"]', '[contenteditable="true"][role="textbox"]', "textarea"];

export function findEditor(): HTMLElement | null {
  for (const sel of EDITORS) {
    const e = document.querySelector<HTMLElement>(sel);
    if (e && e.offsetParent !== null) return e;
  }
  return null;
}

const typed = (e: HTMLElement) => (e instanceof HTMLTextAreaElement ? e.value : (e.innerText ?? "")).trim().length;

/** Puts text into a message box the way a paste would, so the site's own editor code handles it. */
export async function writeInto(editor: HTMLElement, text: string): Promise<boolean> {
  editor.focus();
  if (editor instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    setter?.call(editor, text);
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    return typed(editor) > 0;
  }
  const before = typed(editor);
  const data = new DataTransfer();
  data.setData("text/plain", text);
  // dispatchEvent is false when the site's editor took the paste for itself. Several do the work a moment later
  // (Claude, Gemini, Kimi), so the box gets time to grow first: typing the text in as well would put it there twice.
  const taken = !editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  for (let i = 0; i < (taken ? 10 : 2) && typed(editor) <= before; i++) await new Promise((r) => setTimeout(r, 60));
  if (typed(editor) > before) return true;
  // Editors that ignore synthetic paste events still accept an insertText command.
  document.execCommand("insertText", false, text);
  return typed(editor) > before;
}

/** A request fanned out to several assistants at once is left under one key per assistant. */
export const handoffKeyFor = (source: Source) => `${HANDOFF_KEY}:${source}`;

async function tryHandoff(source: Source): Promise<void> {
  const own = handoffKeyFor(source);
  const got = await chrome.storage.local.get([HANDOFF_KEY, own]);
  const fresh = (h: Handoff | undefined) => h && h.target === source && Date.now() - h.at <= FRESH_MS;
  const key = fresh(got[own] as Handoff | undefined) ? own : fresh(got[HANDOFF_KEY] as Handoff | undefined) ? HANDOFF_KEY : null;
  if (!key) return;
  const h = got[key] as Handoff;
  await chrome.storage.local.remove(key);
  // A tab opened in the background has no focus, and editors want it: the text goes in when the tab is looked at.
  if (document.hidden) await new Promise<void>((done) => document.addEventListener("visibilitychange", () => !document.hidden && done()));
  const started = Date.now();
  const tick = async () => {
    const editor = findEditor();
    if (editor && (await writeInto(editor, h.text))) return;
    if (Date.now() - started < GIVE_UP_MS) setTimeout(() => void tick(), 500);
  };
  void tick();
}

export function installHandoff(source: Source): void {
  void tryHandoff(source);
}
