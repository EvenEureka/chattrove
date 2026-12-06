import { parseDeepSeek } from "../../core/parsers/deepseek.ts";
import { toMs } from "../../core/types.ts";
import { getJson, type Head, type SiteAdapter } from "./sync.ts";

/**
 * DeepSeek: reads the signed-in user's conversations through the same endpoints
 * the chat.deepseek.com web app itself calls. Nothing leaves the browser.
 */
const PAGE_SIZE = 50;

function auth(): Record<string, string> {
  let token: unknown;
  try {
    token = JSON.parse(localStorage.getItem("userToken") ?? "null")?.value;
  } catch {
    token = null;
  }
  if (typeof token !== "string" || !token) throw new Error("not signed in to DeepSeek");
  return { Authorization: `Bearer ${token}` };
}

/** Every answer is wrapped as `{code, data: {biz_code, biz_data}}`. */
async function call(url: string): Promise<any> {
  const res = await getJson(url, auth());
  if (res?.code !== 0 || res?.data?.biz_code !== 0 || !res.data.biz_data) throw new Error(`DeepSeek: ${res?.data?.biz_msg || res?.msg || "unexpected answer"}`);
  return res.data.biz_data;
}

export const deepseekAdapter: SiteAdapter = {
  source: "deepseek",
  async list() {
    const heads: Head[] = [];
    const seen = new Set<string>();
    let cursor = "";
    for (let page = 0; page < 1000; page++) {
      const data = await call(`/api/v0/chat_session/fetch_page?count=${PAGE_SIZE}${cursor}`);
      const sessions: any[] = data.chat_sessions ?? [];
      let fresh = 0;
      for (const s of sessions) {
        if (!s?.id || seen.has(s.id)) continue;
        seen.add(s.id);
        fresh++;
        heads.push({ nativeId: String(s.id), updatedAt: toMs(s.updated_at) });
      }
      const last = sessions.at(-1);
      if (!data.has_more || !last || fresh === 0) break;
      // The next page starts at the last row of this one (it comes back once more and is skipped).
      cursor = `&lte_cursor.updated_at=${last.updated_at}&lte_cursor.id=${encodeURIComponent(last.id)}&lte_cursor.pinned=${last.pinned === true}`;
    }
    return heads;
  },
  async fetch(nativeId) {
    return parseDeepSeek(await call(`/api/v0/chat/history_messages?chat_session_id=${encodeURIComponent(nativeId)}`));
  },
};
