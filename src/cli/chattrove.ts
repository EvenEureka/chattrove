#!/usr/bin/env node
/**
 * chattrove: command-line side of ChatTrove, for the coding sessions that live
 * on this machine (Claude Code and Codex).
 */
import { readFileSync } from "node:fs";
import { briefMain } from "./brief.ts";
import { continueMain } from "./continue.ts";
import { hooksMain } from "./hooks.ts";
import { mcpMain } from "./mcp.ts";
import { packMain } from "./pack.ts";
import { searchMain } from "./search.ts";
import { serveMain } from "./serve.ts";

declare const __VERSION__: string | undefined;
function version(): string {
  if (typeof __VERSION__ === "string") return __VERSION__;
  try {
    return JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
  } catch {
    return "0.0.0";
  }
}

const HELP = `chattrove: find past conversations with AI assistants

  chattrove search WORDS…   search conversations on this machine, print how to get back to each
  chattrove continue …      hand a conversation on to Codex or Claude Code (or print the hand-off note)
  chattrove brief           what other sessions and assistants did on the project in this directory
  chattrove hooks install   make Claude Code and Codex start every session with that briefing
  chattrove serve           link with the browser extension (coding sessions in, web chats out)
  chattrove mcp             MCP server: lets an AI tool search and read your past conversations
  chattrove pack            write a bundle file to import into the extension by hand

Add --help to a command for its options.`;

const [cmd, ...rest] = process.argv.slice(2);
const commands: Record<string, (argv: string[]) => Promise<void>> = { brief: briefMain, continue: continueMain, hooks: hooksMain, pack: packMain, search: searchMain, serve: serveMain, mcp: (argv) => mcpMain(argv, version()) };
try {
  // "chattrove --out x" still packs, as the first version did.
  if (cmd === undefined || cmd === "-h" || cmd === "--help" || cmd === "help") console.log(HELP);
  else if (commands[cmd]) await commands[cmd](rest);
  else if (cmd.startsWith("--")) await packMain([cmd, ...rest]);
  else throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
}
