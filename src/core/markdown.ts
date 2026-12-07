import { type Conversation, SOURCE_LABEL } from "./types.ts";

const iso = (ms: number) => (ms ? new Date(ms).toISOString() : "");
const yaml = (s: string) => JSON.stringify(s);

/**
 * One conversation as a Markdown note: a YAML header (readable by Obsidian and
 * similar tools), then each message under a heading naming who wrote it.
 */
export function toMarkdown(c: Conversation, you = "You"): string {
  const head = ["---", `title: ${yaml(c.title || "(untitled)")}`, `source: ${c.source}`];
  if (c.createdAt) head.push(`created: ${iso(c.createdAt)}`);
  if (c.updatedAt) head.push(`updated: ${iso(c.updatedAt)}`);
  if (c.url) head.push(`url: ${c.url}`);
  if (c.project) head.push(`project: ${yaml(c.project)}`);
  head.push("tags: [ai-chat]", "---", "", `# ${(c.title || "(untitled)").replace(/\s+/g, " ")}`, "");
  const body = c.messages.map((m) => `## ${m.role === "user" ? you : SOURCE_LABEL[c.source]}\n\n${m.text.trim()}\n`);
  return head.join("\n") + "\n" + body.join("\n");
}

/** A file name that every common file system accepts. */
export function safeName(title: string, max = 80): string {
  const s = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, max)
    .trim();
  return s || "untitled";
}

/** `<assistant>/<date> <title>.md` for every conversation; a repeated name gets a number. */
export function markdownFiles(conversations: Conversation[], you = "You"): { name: string; text: string }[] {
  const used = new Set<string>();
  return conversations.map((c) => {
    const day = c.updatedAt ? new Date(c.updatedAt).toISOString().slice(0, 10) : "undated";
    const stem = `${SOURCE_LABEL[c.source]}/${day} ${safeName(c.title)}`;
    let name = `${stem}.md`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem} (${n}).md`;
    used.add(name.toLowerCase());
    return { name, text: toMarkdown(c, you) };
  });
}
