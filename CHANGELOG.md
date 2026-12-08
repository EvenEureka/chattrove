# Changelog

## 1.6.0 (2026-12-07)

Cross-check: the reviewers on each other's comments, names hidden.

- On the board, **Cross-check** writes a request into each reviewer's message box: the comments of the other reviewers, labelled "Reviewer A", "Reviewer B", each with a short id, and the instruction to answer `[id] agree / partly / disagree — why`. A reviewer is not shown its own comments. You press send.
- The verdicts come back through sync and land on the comment they are about: who agrees, who objects and why.
- "Backed by 2+" now counts a comment another reviewer agreed with, next to one two reviewers both raised. "Contested" shows the comments another reviewer agreed with only in part or not at all.
- Checked in the sandbox with real models (Codex and Claude Code as the two reviewers): each was sent the other's 10 and 11 comments with no name in the request; all 21 verdict lines were read back onto the right cards (15 agree, 6 partly, none disagree); the rest of the review ran on as before, with the second round raising none of the dismissed points.
- Not checked: the real web apps past the message box, as before. Whether models are less agreeable with a third reviewer in the mix: the sandbox has two.
- README: a clip of a cross-check. Its verdicts are written by hand.

## 1.5.1 (2026-12-07)

A whole review run in a sandbox, and what it turned up.

- `scripts/sandbox-review.mjs`: the built extension in a throwaway browser profile, with stand-ins for chatgpt.com and claude.ai that speak the endpoints the extension syncs from. There the script presses send, and every message is answered by a real model (Codex for the ChatGPT stand-in, Claude Code for the Claude one).
- Run twice, start to finish: the request reached both boxes exactly as written and was sent; both replies came back through the site adapters and the sync loop; 18 of 18 passage comments were pinned word for word (19 of 19 in the first run); decisions were sent as one instruction; the rewrite came back; a second round followed. In both runs the dismissed sentences were left unchanged by the rewrite and raised by neither reviewer in round two.
- Found there and fixed: two reviewers' comments on the same sentence were listed as separate points of the instruction. They are now one point, the passage once and each reviewer's comment under it (15 points became 7).
- Found there and fixed: with the sources panel open, the board was squeezed into a strip. A review now has the page to itself.
- New: the instruction asks for the rewrite between `<revised>` tags, and "Next round" fills itself in with it once the rewrite is synced.
- Still not checked: the real web apps past the message box. The stand-ins return what a model wrote as plain text; how each web app's own model formats its reply, and Gemini's page-based sync, are not covered.

## 1.5.0 (2026-12-07)

One text reviewed by several assistants, decided on one page.

- Library → **Review**: paste a text once; the same request is written into a new chat of each chosen assistant (ChatGPT, Claude, Gemini, DeepSeek, Kimi). You press send in each.
- The board: when the replies are synced, each comment is cut out and pinned to the words of the text it quotes (word for word, else ignoring case, spacing and quote style, else by its longest run of words). Passages are darker where more reviewers have a comment. Comments on the whole text and comments that found no place are listed apart.
- Accept or dismiss each comment, or accept everything two or more reviewers agree on. "Send decisions to" writes one instruction into an assistant's message box: what to apply, what was turned down, change nothing else.
- Next round: the reviewers are told which points were turned down in earlier rounds.
- A tally of whose comments you accept, and how many only that reviewer caught.
- A request left for several assistants at once is kept per assistant, and a tab opened in the background gets its text when you look at it.
- Checked for real: Claude Code and Codex answered the request for a four-paragraph self-introduction; 19 of 19 passage comments were pinned word for word, and 14 of 14 in a second round, where neither raised the two points turned down. On chatgpt.com, claude.ai and gemini.google.com the request was written into the message box whole and once, and cleared again; nothing was sent.
- Not checked: a full round sent on the web apps (ChatTrove and its tests never press send in your accounts), so how closely each web app's reply follows the format, and its return through sync, rest on the CLI runs and on imported conversations. DeepSeek and Kimi were not tried with this request. The Chinese interface layout.
- README: a clip of a review from paste to instruction. The draft is made up; the Claude and ChatGPT comments in it are shortened from the real reviews above, the Gemini comments are written by hand.

## 1.4.0 (2026-12-07)

Coding agents start each session already knowing what happened in the directory, whichever tool did it.

- `chattrove brief`: a short briefing on the project in the current directory: the latest Claude Code and Codex sessions held there (sub-directories count), what was last asked and how the last answer opened, and web chats that share the project's words. Built by rule from files on this machine; prints nothing when there is nothing to tell.
- `chattrove hooks install | remove | status`: one session-start hook entry in `~/.claude/settings.json` and `~/.codex/hooks.json` that runs the briefing; nothing else in those files is touched. `--no-web` leaves web chats out, `--days N` sets how far back sessions count.
- Checked for real: Codex 0.160 with the hook answered, without reading a file, where a Claude Code session had left the work; Claude Code with the hook did the same, and without it answered "I know nothing". Codex loaded the `hooks.json` that `hooks install` wrote and ran the hook. Install, status and remove were run against scratch configuration directories.
- Not checked: the hook installed in a real `~/.claude/settings.json` and `~/.codex/hooks.json` (the runs passed the same hook definition on the command line), and the review step Codex asks for in `/hooks`, which the Codex runs here skipped with its flag for automation.
- README: a clip of the briefing at work, drawn from those runs.

## 1.3.0 (2026-12-06)

Every feature added since 1.0 tried for real, with what that turned up fixed, and a clip of each in the README.

- Fixed: on Claude, Gemini and Kimi a hand-off note or background note was written into the message box twice. Their editors take a paste and write it a moment later, and the fallback typed it in again meanwhile. Found by running the insert on the real sites; now the text lands once on ChatGPT, Claude, Gemini, DeepSeek and Kimi (checked on each, the box cleared afterwards, nothing sent). A browser test covers it.
- The note says more: each later request comes with the sentence its reply opened on, the nearest a rule gets to "what was decided".
- The whole chain goes along: a third leg's note lists every earlier conversation, oldest first, with what was first asked there, and earlier notes are no longer quoted inside later ones.
- A session started from a note is titled after the work it carries on ("↪ Rate limiter for the API"), not after the note's first line.
- For a web chat, the note calls its project a project, not a working directory.
- `chattrove continue --in codex` checked for real: it started Codex 0.160 in the project directory with the note, Codex restated what Claude Code had settled, and the new session was recognised as continuing the old one. A third leg in Claude Code got both earlier sessions in its note.
- `chattrove continue --in claude` starts Claude Code with the note; in a directory Claude Code has not seen it first asks whether you trust the folder, as it does for any start there. The note itself was checked with `claude -p`.
- README: a clip for each of hand-off to another assistant, add to this chat, `chattrove continue`, the chain, MCP lookup, Markdown export, Chatrove import, overview and looks. The browser clips are recordings of the built extension on demo data (`scripts/demo-features.mjs`); the two terminal clips are drawn from the text of real runs.
- Still not checked: the `Alt+Shift+F` key press in an installed Chrome (the panel is opened through the same code in tests), and the Chinese interface layout.

## 1.2.0 (2026-12-06)

Hand a conversation on from one assistant to another, with what came before.

- Hand-off note in place of the whole transcript: the first request, later requests one line each, the last messages word for word, and a request to restate what is settled before going on. Built by rule on your machine. `Alt+1…5` now writes this note.
- `Shift+Enter` in the panel adds a conversation's essentials, as background, to the message box of the page under the panel: the field the cursor was in, on any site. With no message box, the note is on the clipboard and the page says so.
- `chattrove continue (ID | WORDS | --last) [--in codex|claude]`: print the note, or start Codex or Claude Code with it in the directory the work was in.
- MCP: a fourth tool, `get_handoff`; all tools are declared read-only. Checked for real in Codex (`codex exec` listed conversations and fetched a hand-off note) as well as in Claude Code. Before the read-only declaration Codex refused the calls in non-interactive mode.
- Chain: a conversation started from a note is shown as **Continues** / **Continued in** in the Library, and `continues:` in the MCP listings.
- Not checked: `--in codex` / `--in claude` starting the interactive tools (the note and the lookup are tested; the launch itself is a plain process start), and `Shift+Enter` on the real chat sites (tested on a text box and through the same paste path that `Alt+1…5` uses, which was verified on all five sites).

## 1.1.0 (2026-12-06)

- Answers are shown formatted in the Library and in the preview: headings, lists, quotes, code blocks with their language, bold, italics, inline code and links. Built as elements with text set as text, so nothing in a message runs as markup. LaTeX is shown as written, not rendered.
- Export: **Save as Markdown** on a conversation, and **Export all as Markdown (.zip)** in Sources, one note per conversation in a folder per assistant, each with a YAML header that Obsidian reads.
- Search ignores accents in both directions ("da nang" finds "Đà Nẵng", "café" finds "cafe"); the original spelling is what gets highlighted and what the jump looks for on the page.
- Import of a Chatrove / Gemini Vault JSON archive, for people moving from that project; its own sample archive imports in full (6 conversations, 18 messages). Not tried on a real user's archive.

## 1.0.0 (2026-12-06)

- The search panel opens over the page you are on (`Alt+Shift+F`), centred, with the page dimmed behind it. `Esc`, a click outside, or the shortcut again closes it. It uses `activeTab`: access to the tab in front at the moment of the key press, and no access to all websites. On pages the browser does not let extensions touch, the toolbar popup opens as before. A web page that frames the panel by itself gets a blank frame.
- A preview beside the results: the matching message of the selected conversation with the messages around it, the words highlighted.
- Each assistant has its own drawn glyph in place of two letters. They are ChatTrove's own shapes, not vendor logos.
- Motion: results rise in when the panel opens, the overview bars grow, and the message you jump to gets a soft glow. All of it is off when the system asks for reduced motion.
- First run: the empty panel lists each site with its state (not opened, syncing with a progress bar, how many conversations are in, or what failed). A thin line under the search box shows a sync in progress.
- Library overview, shown while no conversation is open: totals, share per assistant, a 26-week activity map, and words that recur in titles (click one to search it).
- Appearance: system, light or dark, and five colours (Library → Sources → Appearance).
- Checked in a test Chromium (unit and end-to-end tests, including a page whose rules forbid frames). Not yet checked: the real keyboard shortcut in an installed Chrome, which the test cannot press.

## 0.9.0 (2026-12-06)

A new look for the popup and the library page. What is stored and synced is unchanged.

- Popup: a search line with the source filters right under it, a coloured tile on each result for its assistant, a clear selected row, section labels ("Recent", "N conversations", "About the same thing"), and the keys shown as key caps in the footer.
- Library: the conversation reads like a chat (your messages on the right, the assistant's on the left), the matched message carries a coloured bar, the title and actions stay in view while scrolling, and "Open original" is the main button.
- Settings are three cards: where conversations come from, search by meaning, local sessions.
- Dates drop the year when it is this year.

## 0.8.0 (2026-12-06)

- MCP server: `chattrove mcp` lets an AI tool (Claude Code, Cursor, Codex) search and read past conversations through three tools, `search_conversations`, `get_conversation` and `list_recent_conversations`. Checked with the official MCP client library (connect, list tools, call each tool, ping, close). Not yet tried inside Claude Code or Cursor themselves.
- Web chats on the command line: with **Also share my web chats** ticked (Library → Sources → Local sessions; off by default), the extension hands ChatGPT, Claude, Gemini, DeepSeek and Kimi conversations to `chattrove serve`, which keeps them in a local file. `chattrove search` and the MCP server then cover every assistant, not only coding sessions.
- Releases are built by GitHub Actions on every version tag: the extension as a zip and the command-line tool as one file. Installing no longer needs Node.
- README rewritten with a recorded demo and screenshots (made-up data; `scripts/demo-shots.mjs`, `scripts/demo-gif.py`); Chinese README in `README.zh-CN.md`.
- For contributors: `CONTRIBUTING.md`, a step-by-step guide to adding a site (`docs/ADDING_A_SITE.md`), adapter and parser templates, issue templates, and a workflow that runs the type check, the tests and the build on every push.
- The popup shows at most three results found by meaning.

## 0.7.0 (2026-12-06)

- Kimi: full-history sync from the signed-in tab on both www.kimi.com and www.kimi.ai (they have separate sign-ins), jump to the matching message, and "continue in Kimi" (Alt+5), which opens on the Kimi address the history was synced from. Checked on a real www.kimi.ai account with one two-turn conversation: listed, all 4 messages read with reasoning left out, link and times correct, all 4 located on the page, the message box accepts the prepared text. Paging through a long list or a long conversation was checked with a page size of 2 on that conversation only; www.kimi.com was not checked (no signed-in session there).
- Not done: Yuanbao (Hunyuan), MiniMax, Doubao.

## 0.6.0 (2026-12-06)

- DeepSeek: full-history sync from the signed-in tab, jump to the matching message, and "continue in DeepSeek" (Alt+4). Checked on a real account: 12 of 12 conversations and all 90 messages read, list and detail times agree, the message box accepts the prepared text.
- Jump works on pages that only keep the messages near the viewport in the document (DeepSeek does): when a message is not found after loading, the conversation is walked a screen at a time. On a real 18-message DeepSeek conversation, 9 of 9 answers were located this way; before, 3 of 9.
- Chat sites are listed in one table (`SITE` in `src/extension/messages.ts`); the background script, the popup and the failure badge read from it, so a new site is an adapter file plus one row.
- Not done: Kimi, Yuanbao (Hunyuan), MiniMax, Doubao. No signed-in session was available for the first three, and Doubao refuses the connection from this region.

## 0.5.0 (2026-12-06)

- Coding sessions without importing by hand. `chattrove search WORDS…` searches Claude Code and Codex sessions in the terminal and prints the resume command for each. `chattrove serve` hands them to the extension, which pulls what changed every five minutes (Library → Sources → Local sessions). The server listens on 127.0.0.1, requires a token and refuses requests addressed to any other host name. Parsed sessions are cached, so only new or changed files are read again.
- ChatGPT Projects: each conversation carries its project's name, and typing the name finds the project's conversations. On a real account the 205 conversations of 17 projects were all already in the main list, so no content had been missing.
- Sync failures are reported: a red mark on the toolbar icon, a line in the popup, and the reason next to the site in the Library page. Covers a failed request, an account that suddenly lists nothing, half or more of the conversations unreadable, and a wrong token or unknown server for local sessions.
- Icons, a privacy policy (PRIVACY.md) and the Chrome Web Store listing text (store/LISTING.md).
- The command-line tool is now `dist/chattrove.mjs` with `search`, `serve` and `pack`.
- Not done: DeepSeek, Kimi and Doubao. No signed-in account was available to check them against, and unverified sync code is not shipped.

## 0.4.0 (2026-12-06)

- Search by meaning (opt-in, Library page → Sources): finds conversations about the same thing even when they do not contain the words typed, and lists them under "About the same thing" after the word matches. The model (multilingual-e5-small, about 118 MB) is downloaded once from huggingface.co and then runs inside the browser; no conversation text leaves the machine. In the test set, 6 of 6 paraphrased queries (Chinese and English) put the right conversation first.
- A persistent index: searching is done by a background document that keeps the index in memory, so the popup opens without loading the whole library each time.
- Continue in another assistant: Alt+1/2/3 in the popup (or the buttons in the Library page) opens a new chat in ChatGPT, Claude or Gemini with the found conversation written into the message box. It keeps the opening question and the latest messages, says how many were left out, and never sends anything. Writing into the message box was checked on the live pages of all three sites.
- Gemini: full history. The sync now reads the chat list and every chat's messages through the endpoints the Gemini page itself uses, instead of only saving chats that were opened. Checked on a real account: 14 of 14 chats read in full.
- The popup shows a warning when the last sync of a site failed.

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
