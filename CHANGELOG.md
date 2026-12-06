# Changelog

## 0.3.0 (2026-12-06)

- Jump to the sentence: Enter now opens the original conversation and scrolls its page to the message that matched, marking it for a few seconds. The page is searched by text, not by site-specific selectors; pages that only render recent messages are scrolled up until the message appears; a hit inside a formula or table falls back to the nearest plain line of the same message. Checked on live pages: ChatGPT (2 of 2 visible messages located) and a formula-heavy Claude conversation (13 of 14 located, in the right order).
- Noise filter: sessions started by scripts (`codex exec`, `claude -p`) are marked and left out of `pack` by default, like subagent sessions (`--include-automated` keeps them). On one month of real Codex history this kept 4 of 161 sessions: the ones typed by a person.

## 0.2.0 (2026-12-06)

The minimal plugin: install, press the shortcut, type, Enter.

- Popup search (toolbar icon or Alt+Shift+F): Enter goes back to the original conversation, Ctrl/Cmd+Enter opens it in the library page, arrow keys move. For a Claude Code or Codex session Enter copies the resume command.
- Sync starts by itself: tabs already open at install time get the sync script injected, and each visit to ChatGPT or Claude syncs what changed. No button to press.
- Gemini: every chat listed in the sidebar is saved by title, so older chats can be found and reopened before they have been opened once.
- Fixed: ChatGPT conversations whose list and detail timestamps disagree were downloaded again on every sync.
- Fixed: Gemini titles (the page markup differs from what 0.1.0 assumed).
- Sync fetches three conversations at a time and remembers conversations with no readable text.
- Verified against real signed-in accounts: ChatGPT (661 conversations listed) and Claude (184 listed) list, fetch and parse correctly; Gemini message and sidebar selectors match the live page.
- The 0.1.0 search page stays as the Library page (reading, import, delete).

## 0.1.0 (2026-12-06)

First version.

- Browser extension (Chrome, Manifest V3) with one search page over all stored conversations.
- ChatGPT and Claude: full-history sync from the signed-in tab, incremental after the first run.
- Gemini: saves each conversation opened on the page.
- Claude Code and Codex: `pack` command writes a bundle of local sessions; the extension imports it.
- Import of official ChatGPT and Claude `conversations.json` exports and of raw `.jsonl` session files.
- Search: case-insensitive substring match (works for Chinese), all terms required, quoted phrases, source filter, highlighted snippets, link back to the original or the resume command.
- All data stays in the browser's local storage.
