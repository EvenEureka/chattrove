import { parseChatGPT } from "../../core/parsers/chatgpt.ts";
import { toMs } from "../../core/types.ts";
import { getJson, type Head, type SiteAdapter } from "./sync.ts";

/**
 * ChatGPT: reads the signed-in user's conversations through the same endpoints
 * the ChatGPT web app itself calls. Nothing leaves the browser.
 */
const PAGE_SIZE = 100;

let token: { value: string; at: number } | null = null;

async function auth(): Promise<Record<string, string>> {
  if (!token || Date.now() - token.at > 10 * 60 * 1000) {
    const session = await getJson("/api/auth/session");
    if (!session?.accessToken) throw new Error("not signed in to ChatGPT");
    token = { value: session.accessToken, at: Date.now() };
  }
  return { Authorization: `Bearer ${token.value}` };
}

export const chatgptAdapter: SiteAdapter = {
  source: "chatgpt",
  async list() {
    const heads: Head[] = [];
    const seen = new Set<string>();
    for (const archived of [false, true]) {
      for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await getJson(
          `/backend-api/conversations?offset=${offset}&limit=${PAGE_SIZE}&order=updated&is_archived=${archived}`,
          await auth(),
        );
        const items: any[] = page?.items ?? [];
        let fresh = 0;
        for (const it of items) {
          if (!it?.id || seen.has(it.id)) continue;
          seen.add(it.id);
          fresh++;
          heads.push({ nativeId: it.id, updatedAt: toMs(it.update_time) });
        }
        if (items.length < PAGE_SIZE || fresh === 0) break;
      }
    }
    return heads;
  },
  async fetch(nativeId) {
    return parseChatGPT(await getJson(`/backend-api/conversation/${nativeId}`, await auth()));
  },
};
