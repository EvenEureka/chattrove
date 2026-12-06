# Changelog

## 0.1.0 (2026-12-06)

First version.

- Browser extension (Chrome, Manifest V3) with one search page over all stored conversations.
- ChatGPT and Claude: full-history sync from the signed-in tab, incremental after the first run.
- Gemini: saves each conversation opened on the page.
- Claude Code and Codex: `pack` command writes a bundle of local sessions; the extension imports it.
- Import of official ChatGPT and Claude `conversations.json` exports and of raw `.jsonl` session files.
- Search: case-insensitive substring match (works for Chinese), all terms required, quoted phrases, source filter, highlighted snippets, link back to the original or the resume command.
- All data stays in the browser's local storage.
