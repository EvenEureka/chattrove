import { type Conversation, type Source, SOURCE_LABEL } from "./types.ts";

export interface HandoffOptions {
  /** Upper bound on the length of the whole prompt. */
  maxChars?: number;
  /** Upper bound on any one message inside it. */
  maxMessageChars?: number;
}

/** The assistants a conversation can be continued in, and where a new chat starts. */
export const HANDOFF_TARGETS: { source: Source; url: string }[] = [
  { source: "chatgpt", url: "https://chatgpt.com/" },
  { source: "claude", url: "https://claude.ai/new" },
  { source: "gemini", url: "https://gemini.google.com/app" },
  { source: "deepseek", url: "https://chat.deepseek.com/" },
  { source: "kimi", url: "https://www.kimi.com/" },
];

const CJK = /[㐀-鿿぀-ヿ가-힯]/g;

function mostlyCJK(conv: Conversation): boolean {
  const sample = conv.messages
    .filter((m) => m.role === "user")
    .slice(0, 5)
    .map((m) => m.text.slice(0, 400))
    .join("");
  if (!sample) return false;
  return (sample.match(CJK)?.length ?? 0) / sample.length > 0.2;
}

/**
 * A prompt that hands a past conversation to another assistant so the user can
 * carry on there. It always keeps the opening question (what the conversation
 * was about) and as many of the latest messages as fit, and says so when
 * messages in between were left out. The prompt ends where the user types
 * their next message.
 */
export function handoffPrompt(conv: Conversation, options: HandoffOptions = {}): string {
  const maxChars = options.maxChars ?? 30_000;
  const maxMessage = options.maxMessageChars ?? 6_000;
  const zh = mostlyCJK(conv);
  const from = SOURCE_LABEL[conv.source];
  const line = (i: number) => {
    const m = conv.messages[i];
    const text = m.text.length > maxMessage ? m.text.slice(0, maxMessage) + (zh ? "\n[…此条消息已截断…]" : "\n[…message cut short…]") : m.text;
    return `${m.role === "user" ? (zh ? "我" : "Me") : from}: ${text}`;
  };

  const head = zh
    ? `下面是我之前和 ${from} 的一段对话（标题：${conv.title}）。请先读完，然后接着帮我继续。`
    : `Below is a conversation I had earlier with ${from} (title: ${conv.title}). Read it, then help me carry on from where it stopped.`;
  const tail = zh ? "我接下来的问题：" : "My next message:";

  const n = conv.messages.length;
  const budget = maxChars - head.length - tail.length - 200;
  const firstLine = n ? line(0) : "";
  // Fill from the end backwards, after reserving room for the opening message.
  const kept: string[] = [];
  let used = firstLine.length;
  let i = n - 1;
  for (; i >= 1; i--) {
    const l = line(i);
    if (used + l.length + 2 > budget && kept.length > 0) break;
    kept.unshift(l);
    used += l.length + 2;
    if (used > budget) {
      i--;
      break;
    }
  }
  const omitted = i; // messages 1..i were left out
  const parts = [head, "", "<conversation>"];
  if (n) parts.push(firstLine);
  if (omitted > 0) parts.push(zh ? `[…中间省略了 ${omitted} 条消息…]` : `[…${omitted} messages in between left out…]`);
  parts.push(...kept, "</conversation>", "", tail + " ");
  return parts.join("\n\n").replace(/\n\n\n+/g, "\n\n");
}

// ---------- handing a conversation on ----------

/**
 * A line every hand-off carries. When the new conversation is later stored,
 * this is how ChatTrove knows it continues the old one (see `continuedFrom`).
 */
const MARK = /\(ChatTrove · continues ([a-z-]+:[^\s)]+)\)/g;
export const handoffMark = (id: string) => `(ChatTrove · continues ${id})`;

/** Ids of the conversations this one was handed on from, in the order they appear. */
export function continuedFrom(conv: Conversation): string[] {
  const out: string[] = [];
  for (const m of conv.messages) {
    if (m.role !== "user" || !m.text.includes("ChatTrove · continues")) continue;
    for (const hit of m.text.matchAll(MARK)) if (hit[1] !== conv.id && !out.includes(hit[1])) out.push(hit[1]);
  }
  return out;
}

export interface Chains {
  /** conversation id → ids it continues */
  from: Map<string, string[]>;
  /** conversation id → ids that continue it */
  to: Map<string, string[]>;
}
export function chains(conversations: Conversation[]): Chains {
  const from = new Map<string, string[]>();
  const to = new Map<string, string[]>();
  for (const c of conversations) {
    const prev = continuedFrom(c);
    if (!prev.length) continue;
    from.set(c.id, prev);
    for (const p of prev) to.set(p, [...(to.get(p) ?? []), c.id]);
  }
  return { from, to };
}

export interface BriefOptions {
  /** Upper bound on the whole text. */
  maxChars?: number;
  /**
   * "continue": the reader takes over the conversation (a new chat, or a coding agent).
   * "background": the text is added to a conversation already under way.
   */
  mode?: "continue" | "background";
  /** Say that the full conversation can be read through the chattrove tools (for readers that have them). */
  tools?: boolean;
  /** The conversations this one was handed on from, oldest first (see `lineage`). */
  earlier?: { title: string; asked: string }[];
}

/** The chain of hand-offs behind a conversation, oldest first: each one's title and what was first asked in it. */
export function lineage(conv: Conversation, find: (id: string) => Conversation | undefined, max = 5): { title: string; asked: string }[] {
  const out: { title: string; asked: string }[] = [];
  const seen = new Set([conv.id]);
  let at: Conversation | undefined = conv;
  while (at && out.length < max) {
    const prev: string | undefined = continuedFrom(at).find((id) => !seen.has(id));
    at = prev ? find(prev) : undefined;
    if (!at) break;
    seen.add(at.id);
    // A conversation that itself opened with a hand-off note: what was asked is what followed the note.
    const first = at.messages.find((m) => m.role === "user")?.text ?? "";
    const own = first.includes("ChatTrove · continues") ? first.split(/My next message:|我接下来的问题：/).pop() ?? "" : first;
    out.unshift({ title: at.title || "(untitled)", asked: own.replace(/\s+/g, " ").trim().slice(0, 200) });
  }
  return out;
}

/** The sentence a reply opens its substance with: the first one of some length that is not a question back. */
function gist(reply: string, max: number): string {
  const sentences = reply
    .replace(/```[\s\S]*?```/g, " ")
    .split(/(?<=[.!?。！？])\s+|\n+/)
    .map((s) => s.replace(/^[#>*\-\s\d.)]+/, "").replace(/[*_`]/g, "").trim())
    .filter(Boolean);
  const pick = sentences.find((s) => s.length >= 25 && !/[?？]$/.test(s)) ?? sentences[0] ?? "";
  return pick.length > max ? pick.slice(0, max - 1).trimEnd() + "…" : pick;
}

export const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
};
const cut = (s: string, max: number, note: string) => (s.length > max ? s.slice(0, max).trimEnd() + "\n" + note : s);

/**
 * A hand-off note for a conversation: what was asked at the start, what the
 * user asked for along the way, and the last exchanges word for word. It is
 * put together by rule, with nothing sent anywhere to summarise it; the reader
 * is asked to restate the state before going on, which is where a wrong
 * reading shows. A short conversation is handed over whole.
 */
export function handoffBrief(conv: Conversation, options: BriefOptions = {}): string {
  const maxChars = options.maxChars ?? 12_000;
  const mode = options.mode ?? "continue";
  const zh = mostlyCJK(conv);
  const from = SOURCE_LABEL[conv.source];
  const who = (role: string) => (role === "user" ? (zh ? "我" : "Me") : from);
  const day = conv.updatedAt ? new Date(conv.updatedAt).toISOString().slice(0, 10) : "";
  // A hand-off note this conversation itself opened with is not quoted again: the chain above stands for it,
  // so notes do not grow inside notes. Without the chain (the earlier conversation is gone) it is kept.
  const stood = zh ? "[这里原是一份来自更早对话的交接说明，见上文]" : "[a hand-off note from an earlier conversation stood here; see above]";
  const msgs = options.earlier?.length
    ? conv.messages.map((m) => {
        if (m.role !== "user" || !m.text.includes("(ChatTrove · continues ")) return m;
        const own = (m.text.split(/My next message:|我接下来的问题：/).pop() ?? "").trim();
        return { ...m, text: own && own !== m.text.trim() ? `${stood}\n${own}` : stood };
      })
    : conv.messages;
  const cutNote = zh ? "[…此条已截断…]" : "[…cut short…]";

  const head =
    mode === "continue"
      ? zh
        ? `我要接着之前和 ${from} 的一段对话往下做（标题：${conv.title}${day ? `，${day}` : ""}）。下面是交接说明。`
        : `I am picking up a conversation I had earlier with ${from} (title: ${conv.title}${day ? `, ${day}` : ""}). This is the hand-off note.`
      : zh
        ? `补充背景：下面是我之前和 ${from} 的一段对话的要点（标题：${conv.title}${day ? `，${day}` : ""}），和我们现在聊的有关。`
        : `For background: below are the essentials of a conversation I had earlier with ${from} (title: ${conv.title}${day ? `, ${day}` : ""}). It bears on what we are doing now.`;
  const lines: string[] = [head, handoffMark(conv.id)];
  // For a coding session the project is the directory worked in; on the chat sites it is the name of a project folder.
  const coding = conv.source === "claude-code" || conv.source === "codex";
  if (conv.project) lines.push(coding ? (zh ? `工作目录：${conv.project}` : `It was work in: ${conv.project}`) : zh ? `所在项目：${conv.project}` : `It was in the project: ${conv.project}`);
  const before: string[] = [];
  if (options.earlier?.length) {
    before.push(zh ? "## 在这之前（更早的对话，从最早开始）" : "## Before this conversation (earlier ones it continued, oldest first)");
    before.push(options.earlier.map((e) => `- ${oneLine(e.title, 80)}${e.asked ? (zh ? "：" : ": ") + oneLine(e.asked, 160) : ""}`).join("\n"));
  }

  const closing: string[] = [];
  if (options.tools)
    closing.push(
      zh
        ? `需要更多细节时，用 chattrove 工具读取原对话：get_conversation，id 为 ${conv.id}。`
        : `If you need more than this note, read the original with the chattrove tools: get_conversation with id ${conv.id}.`,
    );
  if (mode === "continue") {
    closing.push(zh ? "动手之前，先用两三句话复述：已经定下来的是什么，还没解决的是什么。" : "Before going on, restate in two or three sentences what has been settled and what is still open.");
    closing.push(zh ? "我接下来的问题：" : "My next message:");
  } else closing.push(zh ? "（背景到此为止。）" : "(End of background.)");

  const fixed = lines.join("\n").length + before.join("\n\n").length + closing.join("\n\n").length + 200;
  const budget = Math.max(1500, maxChars - fixed);
  const whole = msgs.map((m) => `${who(m.role)}: ${m.text}`).join("\n\n");

  const body: string[] = [];
  if (whole.length <= budget * 0.6) {
    // Tags mark where quoted messages begin and end: answers often carry headings of their own.
    body.push(zh ? "## 完整对话" : "## The whole conversation", `<conversation>\n${whole}\n</conversation>`);
  } else {
    const users = msgs.map((m, i) => ({ m, i })).filter((x) => x.m.role === "user");
    const first = users[0];
    if (first) body.push(zh ? "## 最初的目标" : "## What I asked for at the start", cut(first.m.text, Math.floor(budget * 0.2), cutNote));

    // The last exchanges, word for word, as many as fit in about half the room.
    const tailBudget = Math.floor(budget * 0.5);
    const perMessage = Math.floor(tailBudget * 0.6);
    const tail: string[] = [];
    let used = 0;
    let start = msgs.length;
    for (let i = msgs.length - 1; i > (first?.i ?? -1); i--) {
      const text = `${who(msgs[i].role)}: ${cut(msgs[i].text, perMessage, cutNote)}`;
      if (used + text.length > tailBudget && tail.length > 0) break;
      tail.unshift(text);
      used += text.length + 2;
      start = i;
    }

    // What the user asked for between the start and that tail, one line each.
    const between = users.filter((x) => x.i > (first?.i ?? -1) && x.i < start);
    if (between.length) {
      // Each request with how the reply to it opened: the nearest thing to "what was decided" that a rule can give.
      const room = Math.floor(budget * 0.3);
      const rows: string[] = [];
      let size = 0;
      for (let k = between.length - 1; k >= 0 && rows.length < 14; k--) {
        const x = between[k];
        const reply = msgs[x.i + 1]?.role === "assistant" ? gist(msgs[x.i + 1].text, 150) : "";
        const row = `- ${oneLine(x.m.text, 170)}${reply ? `\n  → ${reply}` : ""}`;
        if (size + row.length > room && rows.length > 0) break;
        rows.unshift(row);
        size += row.length + 1;
      }
      body.push(zh ? "## 中途我提过的要求，以及每次回答的开头（按顺序）" : "## What I asked for along the way, and how each reply opened, in order");
      if (rows.length < between.length) body.push(zh ? `（更早的 ${between.length - rows.length} 条未列出）` : `(${between.length - rows.length} earlier ones not listed)`);
      body.push(rows.join("\n"));
    }
    if (tail.length) body.push(zh ? `## 停下来的地方（最后 ${tail.length} 条，原文）` : `## Where it stopped (the last ${tail.length} messages, word for word)`, `<last_messages>\n${tail.join("\n\n")}\n</last_messages>`);
  }
  const last = msgs[msgs.length - 1];
  if (last && mode === "continue") body.push(last.role === "user" ? (zh ? "（最后一条是我发的，还没有得到回答。）" : "(The last message was mine and has no answer yet.)") : zh ? `（对话停在 ${from} 的回答上。）` : `(It stopped on ${from}'s answer.)`);

  const out = [lines.join("\n"), ...before, ...body, ...closing].join("\n\n").replace(/\n\n\n+/g, "\n\n");
  return mode === "continue" ? out + " " : out;
}
