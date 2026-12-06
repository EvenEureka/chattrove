// Template for a new chat site. Copy to src/extension/content/<site>Adapter.ts and fill in the three TODOs.
// The shortest finished example is deepseekAdapter.ts; docs/ADDING_A_SITE.md walks through the whole change.
import { parseExample } from "../../core/parsers/example.ts"; // TODO 1: your parser (see templates/siteParser.ts)
import { toMs } from "../../core/types.ts";
import { getJson, type Head, type SiteAdapter } from "./sync.ts";

export const exampleAdapter: SiteAdapter = {
  source: "example" as never, // the name you added to Source in src/core/types.ts

  /** Every conversation of the signed-in account: its id and when it last changed. */
  async list() {
    const heads: Head[] = [];
    const seen = new Set<string>();
    for (let page = 0; page < 1000; page++) {
      // TODO 2: the request the site's own sidebar makes. Find it in DevTools → Network while scrolling the chat list.
      const data = await getJson(`/api/conversations?page=${page}`);
      let fresh = 0;
      for (const c of (data?.items ?? []) as any[]) {
        if (!c?.id || seen.has(c.id)) continue;
        seen.add(c.id);
        fresh++;
        heads.push({ nativeId: String(c.id), updatedAt: toMs(c.updated_at) });
      }
      // Stop on a page that brings nothing new: some sites repeat the last page for ever.
      if (fresh === 0 || !data?.has_more) break;
    }
    return heads;
  },

  /** One conversation in full, or null when it has no readable text. */
  async fetch(nativeId) {
    // TODO 3: the request the site makes when a chat is opened.
    return parseExample(await getJson(`/api/conversations/${encodeURIComponent(nativeId)}`));
  },
};
