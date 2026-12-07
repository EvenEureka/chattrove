export type Source = "chatgpt" | "claude" | "gemini" | "deepseek" | "kimi" | "claude-code" | "codex";

export const SOURCES: Source[] = ["chatgpt", "claude", "gemini", "deepseek", "kimi", "claude-code", "codex"];

/** A count of zero for every source. */
export const zeroCounts = (): Record<Source, number> => Object.fromEntries(SOURCES.map((s) => [s, 0])) as Record<Source, number>;

export const SOURCE_LABEL: Record<Source, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  kimi: "Kimi",
  "claude-code": "Claude Code",
  codex: "Codex",
};

export type Role = "user" | "assistant";

export interface Message {
  role: Role;
  text: string;
  /** Milliseconds since epoch, when the source records it. */
  ts?: number;
}

export interface Conversation {
  /** `<source>:<nativeId>`; stable across re-imports, so importing twice updates in place. */
  id: string;
  source: Source;
  nativeId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** Link back to the conversation on the web, when there is one. */
  url?: string;
  /** Working directory of a coding session. */
  project?: string;
  /** True for a session spawned by another agent rather than by the user. */
  subagent?: boolean;
  /** True for a session started by a script (`codex exec`, `claude -p`) rather than typed by the user. */
  automated?: boolean;
  messages: Message[];
}

/** Longest message text kept; longer ones are cut. Pasted logs are not what people search for. */
export const MAX_MESSAGE_CHARS = 50_000;

/** Wrapper tags that harnesses inject into "user" messages. Their content was never typed by the user. */
const INJECTED_TAGS = [
  "system-reminder",
  "ide_opened_file",
  "ide_selection",
  "local-command-caveat",
  "local-command-stdout",
  "local-command-stderr",
  "command-name",
  "command-message",
  "command-args",
  "task-notification",
  "environment_context",
  "user_instructions",
  "recommended_plugins",
  "skills_instructions",
  "turn_aborted",
  "user_shell_command",
];

const INJECTED_RE = new RegExp(
  INJECTED_TAGS.map((t) => `<${t}\\b[^>]*>[\\s\\S]*?</${t}>`).join("|"),
  "g",
);

export function stripInjected(text: string): string {
  return text.replace(INJECTED_RE, "").trim();
}

export function clip(text: string): string {
  return text.length > MAX_MESSAGE_CHARS ? text.slice(0, MAX_MESSAGE_CHARS) + "\n…" : text;
}

export function titleFrom(text: string): string {
  // A conversation opened with a ChatTrove hand-off note is named after what it carries on, not after the note.
  if (text.includes("(ChatTrove · continues ")) {
    const next = (text.split(/My next message:|我接下来的问题：/).pop() ?? "").trim();
    const was = /\(title: (.+?)(?:, \d{4}-\d{2}-\d{2})?\)\./.exec(text)?.[1] ?? /（标题：(.+?)(?:，\d{4}-\d{2}-\d{2})?）/.exec(text)?.[1];
    const named = next && next !== text.trim() ? next : (was ?? "").replace(/^↪\s*/, "");
    if (named) return "↪ " + titleFrom(named);
  }
  const line = text.split("\n").find((l) => l.trim().length > 0) ?? "";
  const t = line.trim().replace(/\s+/g, " ");
  return t.length > 80 ? t.slice(0, 80) + "…" : t;
}

/** Appends a message, merging it into the previous one when the role repeats. */
export function pushMessage(messages: Message[], role: Role, text: string, ts?: number): void {
  const t = text.trim();
  if (!t) return;
  const last = messages[messages.length - 1];
  if (last && last.role === role) {
    last.text = clip(last.text + "\n\n" + t);
    return;
  }
  const m: Message = { role, text: clip(t) };
  if (ts !== undefined && Number.isFinite(ts)) m.ts = ts;
  messages.push(m);
}

export function toMs(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e11 ? Math.round(v * 1000) : Math.round(v);
  if (typeof v === "string" && v) {
    const n = Date.parse(v);
    if (!Number.isNaN(n)) return n;
  }
  return undefined;
}
