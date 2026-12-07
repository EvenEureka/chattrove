import type { Conversation, Source } from "../core/types.ts";

/** Messages between content scripts, the background worker and the search page. */
export type Msg =
  /** content script → background: store these conversations. */
  | { type: "upsert"; conversations: Conversation[] }
  /** content script → background: which conversations of this source are already stored? */
  | { type: "known"; source: Source }
  /** content script → background: the project each of these conversations belongs to. */
  | { type: "label"; source: Source; projects: Record<string, string> }
  /** content script → everyone: where a sync stands. */
  | { type: "progress"; source: Source; state: "running" | "done" | "error"; done: number; total: number; saved: number; error?: string }
  /** to every extension page: the store changed. `ids` names what changed; without it, everything may have. */
  | { type: "changed"; ids?: string[] }
  /** popup or page → background: make sure the search engine document is running. */
  | { type: "ensureEngine" }
  /** popup → engine: search by words. */
  | { type: "engine.query"; q: string; sources: Source[]; limit: number }
  /** popup → engine: search by meaning, leaving out conversations already shown. */
  | { type: "engine.semantic"; q: string; sources: Source[]; exclude: string[]; limit: number }
  /** page → engine: switch search by meaning on or off. */
  | { type: "engine.setSemantic"; on: boolean }
  /** engine → pages: progress of the model download or of indexing. */
  | { type: "engine.status"; status: SemanticStatus }
  /** page → background: queue every stored web conversation for sharing with `chattrove serve`. */
  | { type: "shareAll" }
  /** page → background: pull local coding sessions from `chattrove serve` now. */
  | { type: "pullLocal" }
  /** search page → content script: sync now. */
  | { type: "sync" };

/**
 * The chat sites that sync from a signed-in tab. Adding a site means one row here, an adapter and a
 * content entry file named after the source, and the matching lines in manifest.json and build.mjs.
 */
export const WEB_SOURCES = (): Source[] => Object.keys(SITE) as Source[];

export const SITE: Partial<Record<Source, { match: string | string[]; home: string }>> = {
  chatgpt: { match: "https://chatgpt.com/*", home: "https://chatgpt.com/" },
  claude: { match: "https://claude.ai/*", home: "https://claude.ai/new" },
  gemini: { match: "https://gemini.google.com/*", home: "https://gemini.google.com/app" },
  deepseek: { match: "https://chat.deepseek.com/*", home: "https://chat.deepseek.com/" },
  // Kimi has a mainland site and an international one, with separate sign-ins.
  kimi: { match: ["https://www.kimi.com/*", "https://www.kimi.ai/*"], home: "https://www.kimi.com/" },
};

/** A search result as the engine sends it: enough to show a row and to act on it, without the message texts. */
export interface Hit {
  id: string;
  source: Source;
  nativeId: string;
  title: string;
  updatedAt: number;
  url?: string;
  project?: string;
  /** Text shown under the title, with `[start, end)` ranges to highlight. */
  snippet?: { text: string; highlights: [number, number][]; messageIndex?: number };
  /** Probe strings for scrolling the original page to the matching message. */
  probes?: string[];
  matchedMessages: number;
  /** True when found by meaning rather than by the words typed. */
  semantic?: boolean;
}

export interface SemanticStatus {
  on: boolean;
  /** "off", "loading" (model download or start-up), "indexing", "ready", or "error". */
  state: "off" | "loading" | "indexing" | "ready" | "error";
  done: number;
  total: number;
  error?: string;
}

export interface QueryReply {
  hits: Hit[];
  counts: Record<Source, number>;
  semantic: SemanticStatus;
}

/** Where `chattrove serve` listens, as the user entered it in the Library page. */
export interface LocalLink {
  url: string;
  token: string;
  /** Also hand web conversations to that program, for terminal search and MCP. Off unless the user ticks it. */
  share?: boolean;
}

export interface LocalStatus {
  /** "offline": the server is not running or not reachable, which is normal when the machine is away. */
  state: "running" | "done" | "offline" | "error";
  at: number;
  saved: number;
  /** Web conversations handed to the local program this time, and how many still wait. */
  shared?: number;
  waiting?: number;
  error?: string;
}
