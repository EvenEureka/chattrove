// Manual live check: bundle this file, paste it into the console of a signed-in
// chatgpt.com or claude.ai tab, then run `await __chattroveLive("chatgpt", 5)`.
// It exercises the real list/fetch/parse path and reports counts only, never text.
import { chatgptAdapter } from "../../src/extension/content/chatgptAdapter.ts";
import { claudeAdapter } from "../../src/extension/content/claudeAdapter.ts";

async function live(source: "chatgpt" | "claude", sample = 5) {
  const adapter = source === "chatgpt" ? chatgptAdapter : claudeAdapter;
  const out: Record<string, unknown> = { source };
  let t = performance.now();
  try {
    const heads = await adapter.list();
    out.listed = heads.length;
    out.listMs = Math.round(performance.now() - t);
    const times = heads.map((h) => h.updatedAt).filter((x): x is number => typeof x === "number");
    out.withUpdatedAt = times.length;
    if (times.length) {
      out.newest = new Date(Math.max(...times)).toISOString().slice(0, 10);
      out.oldest = new Date(Math.min(...times)).toISOString().slice(0, 10);
    }
    // Sample the newest, the oldest and some from the middle.
    const step = Math.max(1, Math.floor(heads.length / sample));
    const picks = heads.filter((_, i) => i % step === 0).slice(0, sample);
    const fetched: unknown[] = [];
    t = performance.now();
    for (const h of picks) {
      try {
        const c = await adapter.fetch(h.nativeId);
        fetched.push(
          c
            ? {
                ok: true,
                messages: c.messages.length,
                chars: c.messages.reduce((n, m) => n + m.text.length, 0),
                roles: c.messages.map((m) => m.role[0]).join("").slice(0, 40),
                hasTitle: c.title.length > 0,
                updatedMatchesList: h.updatedAt === undefined ? null : Math.abs(c.updatedAt - h.updatedAt) <= 1000,
              }
            : { ok: false, reason: "parsed to nothing" },
        );
      } catch (e) {
        fetched.push({ ok: false, reason: String(e instanceof Error ? e.message : e) });
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    out.fetchMsEach = Math.round((performance.now() - t) / Math.max(1, picks.length));
    out.fetched = fetched;
  } catch (e) {
    out.error = String(e instanceof Error ? e.message : e);
  }
  return out;
}

(globalThis as any).__chattroveLive = live;
