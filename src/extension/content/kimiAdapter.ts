import { parseKimi } from "../../core/parsers/kimi.ts";
import { toMs } from "../../core/types.ts";
import { type Head, type SiteAdapter } from "./sync.ts";

/**
 * Kimi (www.kimi.com and www.kimi.ai): reads the signed-in user's conversations
 * through the same calls the Kimi web app itself makes. Nothing leaves the browser.
 */
const SERVICE = "/apiv2/kimi.gateway.chat.v1.ChatService";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: string, body: unknown): Promise<any> {
  const token = localStorage.getItem("access_token");
  if (!token) throw new Error("not signed in to Kimi");
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${SERVICE}/${method}`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (res.status === 429 && attempt < 4) {
      await sleep(5000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`${res.status} Kimi ${method}`);
    return res.json();
  }
}

const titles = new Map<string, any>();

export const kimiAdapter: SiteAdapter = {
  source: "kimi",
  async list() {
    const heads: Head[] = [];
    let token = "";
    for (let page = 0; page < 1000; page++) {
      const data = await call("ListChats", token ? { page_size: 50, page_token: token } : { page_size: 50 });
      let fresh = 0;
      for (const c of (data?.chats ?? []) as any[]) {
        if (!c?.id || titles.has(c.id)) continue;
        titles.set(c.id, c);
        fresh++;
        heads.push({ nativeId: String(c.id), updatedAt: toMs(c.updateTime) });
      }
      // The last page still carries a token; stop when a page brings nothing new.
      if (fresh === 0 || !data?.nextPageToken) break;
      token = data.nextPageToken;
    }
    return heads;
  },
  async fetch(nativeId) {
    const messages: any[] = [];
    const seen = new Set<string>();
    let token = "";
    for (let page = 0; page < 500; page++) {
      const data = await call("ListMessages", token ? { chat_id: nativeId, page_size: 50, page_token: token } : { chat_id: nativeId, page_size: 50 });
      let fresh = 0;
      for (const m of (data?.messages ?? []) as any[]) {
        if (!m?.id || seen.has(m.id)) continue;
        seen.add(m.id);
        fresh++;
        messages.push(m);
      }
      if (fresh === 0 || !data?.nextPageToken) break;
      token = data.nextPageToken;
    }
    const chat = titles.get(nativeId) ?? (await call("GetChat", { chat_id: nativeId }))?.chat;
    return parseKimi({ chat, messages }, location.origin);
  },
};
