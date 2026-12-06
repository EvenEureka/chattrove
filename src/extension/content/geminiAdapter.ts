import { parseGemini } from "../../core/parsers/gemini.ts";
import type { Head, SiteAdapter } from "./sync.ts";

/**
 * Gemini: reads the signed-in user's conversations through the same
 * "batchexecute" calls the Gemini web app itself makes. Nothing leaves the browser.
 */
const LIST = "MaZiqc";
const READ = "hNvQHb";
const PAGE = 50;
const MAX_TURNS = 300;

interface Tokens {
  at: string;
  bl: string;
  sid: string;
}

let tokens: Tokens | null = null;
const titles = new Map<string, string>();

/** The page embeds the request tokens in an inline script. */
function readTokens(): Tokens {
  if (tokens) return tokens;
  const html = document.documentElement.innerHTML;
  const pick = (key: string) => html.match(new RegExp(`"${key}":"([^"]*)"`))?.[1];
  const at = pick("SNlM0e");
  if (!at) throw new Error("not signed in to Gemini");
  return (tokens = { at, bl: pick("cfb2h") ?? "", sid: pick("FdrFJe") ?? "" });
}

async function rpc(id: string, payload: unknown): Promise<any> {
  const { at, bl, sid } = readTokens();
  const query = new URLSearchParams({ rpcids: id, "source-path": "/app", bl, "f.sid": sid, hl: "en", _reqid: String(100000 + Math.floor(Math.random() * 900000)), rt: "c" });
  const body = new URLSearchParams({ "f.req": JSON.stringify([[[id, JSON.stringify(payload), null, "generic"]]]), at });
  const res = await fetch(`/_/BardChatUi/data/batchexecute?${query}`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/x-www-form-urlencoded;charset=UTF-8", "x-same-domain": "1" },
    body,
  });
  if (!res.ok) throw new Error(`${res.status} batchexecute ${id}`);
  // The reply is a stream of length-prefixed JSON lines; the payload sits in the "wrb.fr" line as a JSON string.
  for (const line of (await res.text()).split("\n")) {
    if (!line.startsWith('[["wrb.fr"')) continue;
    const inner = JSON.parse(line)?.[0]?.[2];
    if (typeof inner === "string") return JSON.parse(inner);
  }
  throw new Error(`unexpected reply from Gemini (${id})`);
}

export const geminiAdapter: SiteAdapter = {
  source: "gemini",
  async list() {
    const heads: Head[] = [];
    const seen = new Set<string>();
    // [0, null, 1] lists ordinary chats, [1, null, 1] pinned ones.
    for (const kind of [0, 1]) {
      let token: string | null = null;
      for (let page = 0; page < 200; page++) {
        const data: any = await rpc(LIST, [PAGE, token, [kind, null, 1]]);
        const chats: any[] = Array.isArray(data?.[2]) ? data[2] : [];
        for (const c of chats) {
          const raw = c?.[0];
          if (typeof raw !== "string" || seen.has(raw)) continue;
          seen.add(raw);
          const nativeId = raw.replace(/^c_/, "");
          if (typeof c[1] === "string") titles.set(nativeId, c[1]);
          const seconds = c?.[5]?.[0];
          heads.push({ nativeId, updatedAt: typeof seconds === "number" ? seconds * 1000 : undefined });
        }
        token = typeof data?.[1] === "string" ? data[1] : null;
        if (!token || chats.length === 0) break;
      }
    }
    return heads;
  },
  async fetch(nativeId) {
    const data = await rpc(READ, [`c_${nativeId}`, MAX_TURNS, null, 1, [0], [4], null, 1]);
    return parseGemini(nativeId, data?.[0], titles.get(nativeId));
  },
};
