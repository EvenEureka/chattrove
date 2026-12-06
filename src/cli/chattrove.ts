#!/usr/bin/env node
/**
 * chattrove: command-line side of ChatTrove, for the coding sessions that live
 * on this machine (Claude Code and Codex).
 */
import { packMain } from "./pack.ts";
import { searchMain } from "./search.ts";
import { serveMain } from "./serve.ts";

const HELP = `chattrove: find past Claude Code and Codex sessions

  chattrove search WORDS…   search the sessions on this machine, print how to resume each
  chattrove serve           let the browser extension pull these sessions by itself
  chattrove pack            write a bundle file to import into the extension by hand

Add --help to a command for its options.`;

const [cmd, ...rest] = process.argv.slice(2);
const commands: Record<string, (argv: string[]) => Promise<void>> = { pack: packMain, search: searchMain, serve: serveMain };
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
