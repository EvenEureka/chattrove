/**
 * Finding one stored message inside a live chat page.
 *
 * The stored text is the raw message (often Markdown); the page shows it
 * rendered. Both sides are "squeezed" (whitespace and Markdown punctuation
 * removed, lower-cased) so that the two forms compare equal, and the page is
 * searched by text rather than by site-specific selectors, which change often.
 */
import { fold } from "./search.ts";

const DROP = /[\s*_`#>|~\\[\]()-]/g;

export function squeeze(s: string): string {
  return s.replace(DROP, "").toLowerCase();
}

/**
 * Squeezed strings to look for, most specific first:
 *  1. a wide window around the first query hit,
 *  2. a narrow window,
 *  3. plain lines of the same message nearest the hit (a formula or table that
 *     holds the hit can render as quite different text; its neighbours still
 *     put the reader in the right message),
 *  4. the bare term (last, because it can match some other message).
 * With no query, the start of the message.
 */
export function probesFor(messageText: string, terms: string[]): string[] {
  const lower = fold(messageText);
  let at = -1;
  let hit = "";
  for (const term of terms) {
    const i = lower.indexOf(term);
    if (i >= 0 && (at < 0 || i < at)) {
      at = i;
      hit = term;
    }
  }
  const out: string[] = [];
  const add = (s: string, min = 2) => {
    const q = squeeze(s);
    if (q.length >= min && !out.includes(q)) out.push(q);
  };
  if (at < 0) {
    add(messageText.slice(0, 80));
    add(messageText.slice(0, 30));
    return out;
  }
  // Windows stop at line breaks where possible: a rendered page may put other text (code headers, buttons) between lines.
  const lineStart = messageText.lastIndexOf("\n", at) + 1;
  const lineEndRaw = messageText.indexOf("\n", at);
  const lineEnd = lineEndRaw < 0 ? messageText.length : lineEndRaw;
  add(messageText.slice(Math.max(lineStart, at - 40), Math.min(lineEnd, at + hit.length + 60)));
  add(messageText.slice(Math.max(lineStart, at - 12), Math.min(lineEnd, at + hit.length + 20)));

  // Neighbouring lines without formula or table syntax, nearest first.
  const lines: { start: number; text: string }[] = [];
  let pos = 0;
  for (const line of messageText.split("\n")) {
    // Within a line, keep the longest stretch of ordinary text between formulas.
    let plain = "";
    for (const seg of line.split(/\$[^$]*\$|\\\(.*?\\\)|\\\[.*?\\\]/)) if (seg.length > plain.length) plain = seg;
    if (plain.trim().length >= 12 && !/[$\\|]/.test(plain)) lines.push({ start: pos, text: plain.trim() });
    pos += line.length + 1;
  }
  lines.sort((x, y) => Math.abs(x.start - at) - Math.abs(y.start - at));
  for (const l of lines.slice(0, 4)) add(l.text.slice(0, 40), 8);

  // As the page shows it: the accents of the original, not the folded form that was typed.
  add(messageText.slice(at, at + hit.length));
  return out;
}

export interface Located<E> {
  element: E;
  /** Index into the probes list of the probe that matched; 0 is the most specific. */
  probe: number;
}

interface TextNodeLike {
  textContent: string | null;
  children: ArrayLike<TextNodeLike>;
}

/**
 * The deepest element under `root` whose text contains a probe. Tries probes in
 * order and returns on the first that is present anywhere under the root.
 */
export function locate<E extends TextNodeLike>(root: E, probes: string[]): Located<E> | null {
  const rootText = squeeze(root.textContent ?? "");
  for (let p = 0; p < probes.length; p++) {
    const probe = probes[p];
    if (!rootText.includes(probe)) continue;
    let node: TextNodeLike = root;
    for (;;) {
      let next: TextNodeLike | null = null;
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i];
        if (squeeze(child.textContent ?? "").includes(probe)) {
          next = child;
          break;
        }
      }
      if (!next) break;
      node = next;
    }
    return { element: node as E, probe: p };
  }
  return null;
}
