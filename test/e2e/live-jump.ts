// Manual live check of jump-to-message: paste the bundle into the console of a
// signed-in tab that shows a conversation, then `await __chattroveJump("chatgpt")`.
// Reports whether stored messages can be located on the rendered page; no text leaves the page.
import { locate, probesFor } from "../../src/core/locate.ts";
import { chatgptAdapter } from "../../src/extension/content/chatgptAdapter.ts";
import { claudeAdapter } from "../../src/extension/content/claudeAdapter.ts";

async function check(source: "chatgpt" | "claude", nativeId: string) {
  const conv = await (source === "chatgpt" ? chatgptAdapter : claudeAdapter).fetch(nativeId);
  if (!conv) return { error: "no conversation" };
  const roots = ["main", '[role="main"]'].map((s) => document.querySelector(s)).filter(Boolean) as Element[];
  roots.push(document.body);
  const out: unknown[] = [];
  const picks = [0, 1, Math.floor(conv.messages.length / 2), conv.messages.length - 2, conv.messages.length - 1].filter((i, k, a) => i >= 0 && a.indexOf(i) === k);
  for (const i of picks) {
    const m = conv.messages[i];
    // A "query term": a word-like run taken from the middle of the message.
    const words = m.text.match(/[\p{L}\p{N}]{4,12}/gu) ?? [];
    const term = (words[Math.floor(words.length / 2)] ?? m.text.slice(0, 6)).toLowerCase();
    const probes = probesFor(m.text, [term]);
    let best: { probe: number; tag: string; len: number; root: string } | null = null;
    for (const root of roots) {
      const hit = locate(root as any, probes) as any;
      if (hit && (!best || hit.probe < best.probe)) best = { probe: hit.probe, tag: hit.element.tagName.toLowerCase(), len: (hit.element.textContent ?? "").length, root: root.tagName.toLowerCase() };
    }
    out.push({ i, role: m.role, msgLen: m.text.length, probes: probes.length, found: best });
  }
  return { messages: conv.messages.length, hasMain: !!document.querySelector("main"), checks: out };
}
(globalThis as any).__chattroveJump = check;
