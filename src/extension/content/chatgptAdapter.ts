import { parseChatGPT } from "../../core/parsers/chatgpt.ts";
import { toMs } from "../../core/types.ts";
import { getJson, type Heads, type SiteAdapter } from "./sync.ts";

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

/** Project name of each conversation that belongs to one. */
const projectOf = new Map<string, string>();

async function listProjects(): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  for (let cursor: string | null = null, pages = 0; pages < 50; pages++) {
    const page: any = await getJson(
      `/backend-api/gizmos/snorlax/sidebar?conversations_per_gizmo=5&owned_only=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      await auth(),
    );
    let fresh = 0;
    for (const it of (page?.items ?? []) as any[]) {
      const g = it?.gizmo?.gizmo;
      if (!g?.id || seen.has(g.id)) continue;
      seen.add(g.id);
      fresh++;
      out.push({ id: g.id, name: String(g.display?.name ?? "") });
    }
    if (fresh === 0 || !page?.cursor) break;
    cursor = String(page.cursor);
  }
  return out;
}

export const chatgptAdapter: SiteAdapter = {
  source: "chatgpt",
  async list() {
    const heads: Heads = [];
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
    // Conversations inside Projects are not all in the main list; each project has its own.
    try {
      for (const project of await listProjects()) {
        for (let cursor: string | null = "0", pages = 0; cursor !== null && pages < 200; pages++) {
          const page: any = await getJson(`/backend-api/gizmos/${project.id}/conversations?cursor=${encodeURIComponent(cursor)}`, await auth());
          const items: any[] = page?.items ?? [];
          for (const it of items) {
            if (!it?.id) continue;
            projectOf.set(it.id, project.name);
            if (seen.has(it.id)) continue;
            seen.add(it.id);
            heads.push({ nativeId: it.id, updatedAt: toMs(it.update_time) });
          }
          cursor = items.length && page?.cursor != null && String(page.cursor) !== cursor ? String(page.cursor) : null;
        }
      }
    } catch (e) {
      // Projects are an extra; the main history must still sync when their endpoints change.
      console.warn("[ChatTrove] could not list ChatGPT projects", e);
      heads.partial = "ChatGPT projects";
    }
    return heads;
  },
  projects: () => Object.fromEntries(projectOf),
  async fetch(nativeId) {
    const conv = parseChatGPT(await getJson(`/backend-api/conversation/${nativeId}`, await auth()));
    const project = projectOf.get(nativeId);
    if (conv && project) conv.project = project;
    return conv;
  },
};
