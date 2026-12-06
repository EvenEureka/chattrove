import { type Conversation, type Message, pushMessage, titleFrom } from "../types.ts";

/**
 * Parses one Gemini conversation as returned by the web app's own "read chat"
 * call: a list of turns, newest first. In each turn the user's text is at
 * `[2][0][0]`, the chosen answer at `[3][0][0][1][0]`, and the time (seconds)
 * at `[4][0]`.
 */
export function parseGemini(nativeId: string, turns: unknown, title?: string): Conversation | null {
  if (!Array.isArray(turns) || turns.length === 0) return null;
  const ordered = [...turns].reverse();
  const messages: Message[] = [];
  let first: number | undefined;
  let last: number | undefined;
  for (const turn of ordered as any[]) {
    const seconds = turn?.[4]?.[0];
    const ts = typeof seconds === "number" ? seconds * 1000 : undefined;
    if (ts !== undefined) {
      first ??= ts;
      last = ts;
    }
    const user = turn?.[2]?.[0]?.[0];
    const answer = turn?.[3]?.[0]?.[0]?.[1]?.[0];
    // Each turn is pushed separately; pushMessage only merges when a turn lacks one side.
    if (typeof user === "string") pushMessage(messages, "user", user, ts);
    if (typeof answer === "string") pushMessage(messages, "assistant", answer, ts);
  }
  if (messages.length === 0) return null;
  return {
    id: `gemini:${nativeId}`,
    source: "gemini",
    nativeId,
    title: (title && title.trim()) || titleFrom(messages[0].text),
    createdAt: first ?? 0,
    updatedAt: last ?? first ?? 0,
    url: `https://gemini.google.com/app/${nativeId}`,
    messages,
  };
}
