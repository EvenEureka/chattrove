import type { Conversation, Source } from "../core/types.ts";

/** Messages between content scripts, the background worker and the search page. */
export type Msg =
  /** content script → background: store these conversations. */
  | { type: "upsert"; conversations: Conversation[] }
  /** content script → background: which conversations of this source are already stored? */
  | { type: "known"; source: Source }
  /** content script → everyone: where a sync stands. */
  | { type: "progress"; source: Source; state: "running" | "done" | "error"; done: number; total: number; saved: number; error?: string }
  /** background → extension pages: the store changed. */
  | { type: "changed" }
  /** search page → content script: sync now. */
  | { type: "sync" };

export const SITE: Partial<Record<Source, { match: string; home: string }>> = {
  chatgpt: { match: "https://chatgpt.com/*", home: "https://chatgpt.com/" },
  claude: { match: "https://claude.ai/*", home: "https://claude.ai/new" },
  gemini: { match: "https://gemini.google.com/*", home: "https://gemini.google.com/app" },
};
