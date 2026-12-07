import { fold, highlightRanges } from "../../core/search.ts";
import { appendMarked, el } from "./common.ts";

/**
 * Shows an assistant's answer the way chat sites do: headings, lists, quotes,
 * code blocks, bold, italics, inline code and links. Everything is built as
 * elements with text set as text, so nothing in a message can run as markup.
 * Search terms are marked inside the text, code included.
 */
export function renderMarkdown(parent: HTMLElement, text: string, terms: string[]): void {
  const put = (to: HTMLElement, s: string) => appendMarked(to, s, terms.length ? highlightRanges(fold(s), terms) : []);

  const INLINE = /(`+)([^`]+?)\1|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|(?<![\w*])\*([^*\n]+?)\*(?![\w*])|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const inline = (to: HTMLElement, s: string) => {
    let at = 0;
    for (const m of s.matchAll(INLINE)) {
      if (m.index! > at) put(to, s.slice(at, m.index));
      if (m[2] !== undefined) put(to.appendChild(el("code")), m[2]);
      else if (m[3] !== undefined || m[4] !== undefined) inline(to.appendChild(el("strong")), m[3] ?? m[4]);
      else if (m[5] !== undefined) inline(to.appendChild(el("em")), m[5]);
      else {
        const a = to.appendChild(el("a"));
        a.href = m[7];
        a.target = "_blank";
        a.rel = "noreferrer noopener";
        put(a, m[6]);
      }
      at = m.index! + m[0].length;
    }
    if (at < s.length) put(to, s.slice(at));
  };

  const lines = text.split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) inline(parent.appendChild(el("p")), para.join("\n"));
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*(```+|~~~+)\s*([\w+#.-]*)\s*$/);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].trimStart().startsWith(fence[1]); i++) body.push(lines[i]);
      const pre = parent.appendChild(el("pre"));
      if (fence[2]) pre.dataset.lang = fence[2];
      put(pre.appendChild(el("code")), body.join("\n"));
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flush();
      inline(parent.appendChild(el(`h${Math.min(6, heading[1].length + 2)}` as "h3")), heading[2].replace(/\s+#+\s*$/, ""));
      continue;
    }
    const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      flush();
      const ordered = /\d/.test(item[2]);
      const list = parent.appendChild(el(ordered ? "ol" : "ul"));
      if (ordered) (list as HTMLOListElement).start = parseInt(item[2], 10) || 1;
      for (; i < lines.length; i++) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (m) {
          const li = list.appendChild(el("li"));
          if (m[1].length >= 2) li.style.marginLeft = `${Math.min(4, Math.floor(m[1].length / 2)) * 1.1}em`;
          inline(li, m[3]);
        } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && list.lastElementChild) {
          inline(list.lastElementChild as HTMLElement, "\n" + lines[i].trim());
        } else break;
      }
      i--;
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const quote: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*>\s?/, ""));
      i--;
      inline(parent.appendChild(el("blockquote")), quote.join("\n"));
      continue;
    }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) {
      flush();
      parent.appendChild(el("hr"));
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line);
  }
  flush();
}
