import { parseClaudeWeb } from "../../core/parsers/claudeWeb.ts";
import { toMs } from "../../core/types.ts";
import { getJson, type Head, type SiteAdapter } from "./sync.ts";

/**
 * Claude: reads the signed-in user's conversations through the same endpoints
 * the claude.ai web app itself calls. Nothing leaves the browser.
 */
const PAGE_SIZE = 100;

let org: string | null = null;

async function orgId(): Promise<string> {
  if (org) return org;
  const fromCookie = document.cookie.match(/(?:^|;\s*)lastActiveOrg=([^;]+)/)?.[1];
  if (fromCookie) return (org = decodeURIComponent(fromCookie));
  const orgs: any[] = await getJson("/api/organizations");
  const pick = orgs?.find((o) => Array.isArray(o?.capabilities) && o.capabilities.includes("chat")) ?? orgs?.[0];
  if (!pick?.uuid) throw new Error("not signed in to Claude");
  return (org = pick.uuid);
}

export const claudeAdapter: SiteAdapter = {
  source: "claude",
  async list() {
    const base = `/api/organizations/${await orgId()}/chat_conversations`;
    const heads: Head[] = [];
    const seen = new Set<string>();
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page: any[] = await getJson(`${base}?limit=${PAGE_SIZE}&offset=${offset}`);
      if (!Array.isArray(page)) break;
      let fresh = 0;
      for (const c of page) {
        if (!c?.uuid || seen.has(c.uuid)) continue;
        seen.add(c.uuid);
        fresh++;
        heads.push({ nativeId: c.uuid, updatedAt: toMs(c.updated_at) });
      }
      // Stop when the page is short, or when the server ignored `offset` and sent the same rows again.
      if (page.length < PAGE_SIZE || fresh === 0) break;
    }
    return heads;
  },
  async fetch(nativeId) {
    const base = `/api/organizations/${await orgId()}/chat_conversations`;
    return parseClaudeWeb(await getJson(`${base}/${nativeId}?tree=True&rendering_mode=messages&render_all_tools=true`));
  },
};
