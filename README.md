<div align="center">

<img src="docs/assets/logo.png" width="96" alt="ChatTrove logo">

# ChatTrove

### One search box, and one shared memory, for every AI you use.

**New: Auto-Brief.** Open Codex and it already knows what Claude Code did here yesterday. No hand-off, no paste, no upload.

**New: Review Board.** Paste a résumé once. Claude, ChatGPT and Gemini each review it, their comments land on your own sentences, and you accept or dismiss them one by one.

<p>
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p>
  <a href="https://github.com/EvenEureka/chattrove/stargazers"><img src="https://img.shields.io/github/stars/EvenEureka/chattrove?style=flat&logo=github&color=b4532a" alt="GitHub stars"></a>
  <a href="https://github.com/EvenEureka/chattrove/actions/workflows/ci.yml"><img src="https://github.com/EvenEureka/chattrove/actions/workflows/ci.yml/badge.svg?branch=main" alt="tests"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/github/v/tag/EvenEureka/chattrove?label=version&color=2f7d6b" alt="version"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/data-100%25%20local-0f8a6c" alt="100% local">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

<p>
  <img src="https://img.shields.io/badge/ChatGPT-0f8a6c?style=for-the-badge" alt="ChatGPT">
  <img src="https://img.shields.io/badge/Claude-c2622d?style=for-the-badge" alt="Claude">
  <img src="https://img.shields.io/badge/Gemini-3b6fd9?style=for-the-badge" alt="Gemini">
  <img src="https://img.shields.io/badge/DeepSeek-4d6bfe?style=for-the-badge" alt="DeepSeek">
  <img src="https://img.shields.io/badge/Kimi-2f7d6b?style=for-the-badge" alt="Kimi">
  <img src="https://img.shields.io/badge/Claude%20Code-8a4fc2?style=for-the-badge" alt="Claude Code">
  <img src="https://img.shields.io/badge/Codex-4a5560?style=for-the-badge" alt="Codex">
</p>

<img src="docs/assets/demo.gif" width="880" alt="Press the shortcut, type what you remember, press Enter: ChatTrove opens the original conversation at the matching sentence">

<sub>Recorded from the real extension with made-up conversations, on a stand-in chat page.</sub>

</div>

## 🧭 Auto-Brief: stop re-explaining your project to every AI

You worked with Claude Code yesterday. Today you open Codex, and it knows nothing. So you explain it all again, or go looking for something to paste.

**With Auto-Brief, every coding agent starts the session already briefed**: which sessions were held in this directory, in whichever tool, what was last asked, where the work stopped, and which of your ChatGPT, Claude or Gemini chats are about the same thing.

<p align="center"><img src="docs/assets/brief.gif" width="860" alt="A new Claude Code session knows nothing of earlier work. After one chattrove hooks install, Codex and Claude Code each start already knowing what the other did in the directory"></p>

```bash
chattrove hooks install    # once. That is the whole setup.
```

| | |
|---|---|
| **Zero steps** | Nothing to trigger, search or paste. The agent is briefed before your first message. |
| **Works on the history you already have** | It reads the session files Claude Code and Codex already keep. Nothing had to be switched on beforehand, and yesterday's work counts from the first run. |
| **Web chats count too** | A ChatGPT, Claude, Gemini, DeepSeek or Kimi chat about the same project is listed next to the coding sessions. |
| **Nothing new to trust** | No account, no cloud, no extra database. Built by rule on your machine in about a tenth of a second. Open source, MIT. |
| **Tried for real** | Asked the same question without reading a file: Claude Code without it said "I know nothing"; Codex 0.160 and Claude Code with it each reported the other's progress, open items and constraints. |

[How it works, and what it sends where →](#-start-every-session-knowing-what-happened)

## 📝 Review Board: one text, three reviewers, one page

You want Claude, ChatGPT and Gemini to each check your résumé or self-introduction. That means pasting it three times, reading three long replies that raise different points, and pasting all of them into one chat to get a rewrite.

**With the Review Board you paste once and decide on one page.** The same request goes into each assistant's message box. Their comments come back pinned to the words of your text they are about, darker where more of them point at the same place. You accept or dismiss each comment, and one instruction goes to whichever assistant does the rewrite.

<p align="center"><img src="docs/assets/review.gif" width="860" alt="A self-introduction is pasted once in the ChatTrove Library; the same request appears in the message boxes of ChatGPT, Claude and Gemini; their comments are shown on the text, darker where reviewers agree; comments are accepted or dismissed; one instruction is written into Claude's message box; the next round carries the dismissed points; a tally shows whose comments were taken"></p>

| | |
|---|---|
| **Paste once** | Library → **Review**. The request is written into a new chat of each assistant you pick. You press send; ChatTrove never does. |
| **Comments on your words** | The request asks each reviewer to quote the words a comment is about. ChatTrove finds that quote in your text and puts the comment there. A sentence three reviewers flagged is darker than one a single reviewer flagged. |
| **Decide, then one instruction** | Accept or dismiss each comment, or accept everything two or more reviewers back in one click. "Send decisions to" writes a single note: apply these, leave those, change nothing else. Two reviewers on the same sentence become one point. |
| **Reviewers remember your "no"** | The next round starts from the rewrite, filled in for you, and tells every reviewer which points you already turned down. |
| **Cross-check, names hidden** | One click asks each reviewer what it makes of the others' comments, shown to it as "Reviewer A" and "Reviewer B". Their verdicts land on each comment: who agrees, who objects and why. "Contested" lists the ones a reviewer pushed back on. |
| **Your own scorecard** | A tally of whose comments you accept, and who caught things nobody else did. |
| **Your subscriptions, your machine** | It runs in the official web apps you are signed in to. No API key. Comments are matched by string search in your browser; no model is called to merge them. |
| **Tried for real** | A whole review ran in a sandbox: the extension, stand-in ChatGPT and Claude sites where send is pressed, and real models answering (`scripts/sandbox-review.mjs`). Every passage comment landed on the exact words (18 of 18, and 19 of 19 in another run). The rewrite left the dismissed sentences alone, and in round two neither reviewer raised them again. In the cross-check, each model got the other's comments with no name in the request, and all 21 verdicts landed on the right comments. On the real chatgpt.com, claude.ai and gemini.google.com the request went into the message box whole, once, unsent. |

<p align="center"><img src="docs/assets/crosscheck.gif" width="860" alt="On the review board, Cross-check puts the other reviewers' comments, labelled Reviewer A and Reviewer B, into ChatGPT's message box; the verdicts of all three reviewers then show on each comment; the Contested filter lists the comments a reviewer pushed back on"><br><sub><b>Cross-check.</b> Each reviewer judges the others' comments without knowing whose they are.</sub></p>

## 🤔 The problem

You asked an AI about this months ago. The answer was good. Which AI was it?

So you open ChatGPT and scroll. Then Claude. Then Gemini, DeepSeek, Kimi. Each has its own history, its own search, and none of them knows about the others. The coding sessions in your terminal are not searchable at all. And every time you switch tools, the new one starts from zero.

**ChatTrove puts every one of those conversations behind a single search box, takes you back to the exact sentence, and tells each coding agent what the others already did.**

## ✨ What you get

<table>
<tr>
<td width="50%" valign="top">

### 🧭 Auto-Brief: agents that already know
After one `chattrove hooks install`, Claude Code and Codex start every session with a briefing on the directory: the latest sessions there in either tool, where each stopped, and related web chats. No hand-off step.

### 📝 Review Board: several AIs, one page
Paste a text once and have ChatGPT, Claude and Gemini review it. Each comment is pinned to the words it is about; you accept or dismiss, and one instruction goes to the assistant that rewrites.

### 🔎 One box, every AI
`Alt+Shift+F` opens a search panel over whatever page you are on. Type a few words: results from seven assistants come back together, and the matching part of the selected conversation shows beside the list before you open anything.

### 🎯 Lands on the sentence
The original conversation opens scrolled to the message that matched, highlighted. It works on pages that only render what is on screen, by walking the conversation until the message appears.

### 🔁 Carry a chat to another AI
Claude ran out of room, or you want a second opinion? `Alt+1…5` opens a new chat in ChatGPT, Claude, Gemini, DeepSeek or Kimi with a hand-off note in the message box: what you asked at the start, what you asked along the way, and the last exchanges word for word. `Shift+Enter` adds the same essentials to the chat you are already in. `chattrove continue` does it between Claude Code and Codex. You press send. Or skip the step: after `chattrove hooks install`, Claude Code and Codex start each session already briefed on what the other did in that directory.

</td>
<td width="50%" valign="top">

### 🧠 Search by meaning
Remember the idea and not the words? Turn on the built-in multilingual model and ask in your own words. It runs inside your browser.

### 🤖 A memory your AI tools can read (MCP)
`chattrove mcp` lets Claude Code, Cursor or Codex search and read what you discussed with *any* assistant. "Find where I worked out the retry bug with ChatGPT" becomes a tool call.

### 💻 Coding sessions too
`chattrove search` finds a Claude Code or Codex session from the terminal and prints the command that resumes it. `chattrove serve` feeds them to the extension automatically.

### 🔒 Nothing leaves your computer
No account, no server, no analytics. The library lives in your browser profile and one button deletes it.

</td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/meaning.png" alt="Search by meaning: a question in other words finds the right conversations"></td>
<td width="50%"><img src="docs/assets/jump.png" alt="The original page, scrolled to the matching message and highlighted"></td>
</tr>
<tr>
<td align="center"><sub><b>Search by meaning.</b> None of the words typed occur in these conversations.</sub></td>
<td align="center"><sub><b>Jump to the sentence.</b> The match is outlined in the original page.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/library.png" alt="The Library page: results on the left, the full conversation on the right"></td>
</tr>
<tr>
<td colspan="2" align="center"><sub><b>The Library page.</b> Read a whole conversation without leaving the search.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/looks.gif" alt="The Library overview in light and dark and in several accent colours: totals, share per assistant, a 26-week activity map and recurring title words"></td>
</tr>
<tr>
<td colspan="2" align="center"><sub><b>Your overview, in your colours.</b> Totals, share per assistant, 26 weeks of activity, recurring title words; light or dark, five accents. Computed in your browser.</sub></td>
</tr>
</table>

## 🧩 Supported assistants

| Assistant | Full history | Jump to sentence | Continue here | How it gets in |
|---|:---:|:---:|:---:|---|
| ChatGPT (incl. Projects) | ✅ | ✅ | ✅ | automatic, from your signed-in tab |
| Claude | ✅ | ✅ | ✅ | automatic, from your signed-in tab |
| Gemini | ✅ | ✅ | ✅ | automatic, from your signed-in tab |
| DeepSeek | ✅ | ✅ | ✅ | automatic, from your signed-in tab |
| Kimi (kimi.com, kimi.ai) | ✅ | ✅ | ✅ | automatic, from your signed-in tab |
| Claude Code | ✅ | resume command | — | `chattrove serve` or terminal search |
| Codex | ✅ | resume command | — | `chattrove serve` or terminal search |

Each assistant was checked against a real signed-in account (Kimi on kimi.ai); the numbers are in the [changelog](CHANGELOG.md). Next on the list: Yuanbao, MiniMax, Doubao. [Adding a site](#-add-your-favourite-ai) takes one small file.

## 🚀 Quick start

Works in Chromium browsers (Chrome, Edge, Brave, Arc).

1. Download `chattrove-extension-<version>.zip` from the [latest release](https://github.com/EvenEureka/chattrove/releases/latest) and unzip it.
2. Open `chrome://extensions`, switch on **Developer mode**, click **Load unpacked** and pick the unzipped folder.

That is all. Keep your AI tabs open once and the history syncs by itself: a few minutes for several hundred conversations the first time, seconds afterwards.

## ⌨️ Using it

| Key | What happens |
|---|---|
| `Alt+Shift+F` | Open the search panel over the current page (on pages the browser protects, the toolbar popup opens instead) |
| `Esc` | Close it |
| `Enter` | Go to the original conversation, at the matching message. For a coding session, copy its resume command |
| `Ctrl/⌘ + Enter` | Read the conversation in the Library page |
| `Alt + 1…5` | Continue it in ChatGPT / Claude / Gemini / DeepSeek / Kimi, starting from a hand-off note |
| `Shift + Enter` | Add its essentials, as background, to the message box of the page you are on (any site) |
| `↑` `↓` | Move through results |

Search tips: every word must appear; put a phrase in `"quotes"`; Chinese needs no word segmentation; a ChatGPT project's name finds its conversations; the coloured labels under the search box switch assistants on and off.

The Library page shows an overview while no conversation is open: how many conversations and messages you have, where they happened, a 26-week activity map and the words that recur in your titles. Library → Sources → Appearance sets light or dark and one of five colours.

**Markdown export.** An open conversation has **Save as Markdown**; Library → Sources → **Export all as Markdown (.zip)** writes the whole library, one folder per assistant. The notes are plain Markdown with a small header, for Obsidian, git or anything else.

<p align="center"><img src="docs/assets/export.gif" width="820" alt="Save as Markdown writes one conversation as a Markdown note; Export all writes a zip with one folder per assistant"><br><sub><b>Your conversations as files.</b> The note and the zip listing shown are the files the extension wrote.</sub></p>

**Search by meaning** is off until you ask for it: Library → Sources → turn it on. A 118 MB model downloads once, then everything runs locally.

**When sync breaks** (the sites change their internals from time to time) the toolbar icon shows a red mark and the Library page says which site and why. It never fails quietly.

<details>
<summary>Build from source instead</summary>

Requires Node 22.18 or newer.

```bash
git clone https://github.com/EvenEureka/chattrove.git
```

```bash
cd chattrove && npm install && npm run build
```

Load `dist/extension` as above. The command-line tool is `dist/chattrove.mjs`.

</details>

## 💻 Coding sessions (Claude Code, Codex)

These live as files on the machine where you ran them. Sessions run by subagents or scripts are skipped; what is left is what you typed.

The command-line tool is one file, `chattrove.mjs`, on the [release page](https://github.com/EvenEureka/chattrove/releases/latest). It needs Node 20 or newer and nothing else.

Search from the terminal, nothing to set up:

```bash
node chattrove.mjs search qsub Eqw
```

Have them in the extension next to your web chats:

```bash
node chattrove.mjs serve
```

It prints an address and a token; enter both in Library → Sources → Local sessions. The extension asks for new sessions every five minutes. The server listens on `127.0.0.1` only. Sessions on a remote machine? Forward the port first:

```bash
ssh -L 8765:127.0.0.1:8765 your-host
```

## 🔁 Hand a conversation on

A conversation that stalled in one assistant can carry on in another, with what came before.

| From → to | How |
|---|---|
| Any stored conversation → a new chat in ChatGPT, Claude, Gemini, DeepSeek, Kimi | Find it, `Alt + 1…5` |
| Any stored conversation → the chat you are in now, on any site | Open the panel there, find it, `Shift + Enter` |
| Claude Code ⇄ Codex | `chattrove continue --last --in codex` (or `--in claude`) in the project directory |
| Anything → an AI tool that has the MCP server | Ask it to continue; it calls `get_handoff` and can read the original with `get_conversation` |

<table>
<tr>
<td width="50%"><img src="docs/assets/handoff.gif" alt="Find a conversation, press Alt+2, and a new chat opens in Claude with the hand-off note in the message box"></td>
<td width="50%"><img src="docs/assets/insert.gif" alt="Open the panel in a chat, find an earlier conversation, press Shift+Enter, and its essentials are written into the message box"></td>
</tr>
<tr>
<td align="center"><sub><b>To another assistant.</b> <code>Alt + 2</code> opens a new chat in Claude with the note written in. You press send.</sub></td>
<td align="center"><sub><b>Into the chat you are in.</b> <code>Shift + Enter</code> adds the earlier conversation as background. Nothing is sent.</sub></td>
</tr>
</table>

```bash
chattrove continue --last --in codex      # the latest Claude Code session here, carried on in Codex
chattrove continue "retry logic" --in claude
chattrove continue "kalman gain"          # print the note, to paste or pipe anywhere
```

<p align="center"><img src="docs/assets/continue.gif" width="820" alt="chattrove continue --last --in codex starts Codex with the hand-off note, and Codex restates what Claude Code had settled"><br><sub><b>Claude Code yesterday, Codex today.</b> Drawn from a real run: the command started Codex 0.160 with this note, and this is what Codex answered.</sub></p>

The note is put together by rule on your machine: the first request, each later request with the sentence its reply opened on, the last messages word for word, and a request that the new assistant restate what is settled before going on. A short conversation goes over whole. Nothing is sent anywhere to summarise it, and nothing is sent for you. A web chat cannot look things up later; a coding agent with the MCP server can.

Each note carries one line naming the conversation it continues. When the new conversation is synced, the Library shows the chain: **Continues** and **Continued in**, across assistants. A third leg gets the whole chain in its note: every earlier conversation, oldest first, with what was first asked there.

<p align="center"><img src="docs/assets/chain.gif" width="820" alt="In the Library, a Codex session shows the Claude Code session it continues, and that one links forward"><br><sub><b>The chain, in the Library.</b> Each session links to the one before and the one after.</sub></p>

## 🧭 Start every session knowing what happened

Switching tools should not mean explaining the project again. With the start hook installed, Claude Code and Codex open every session with a short briefing on the directory they start in: the latest sessions held there in either tool, what was last asked and how the last answer opened, and web chats that share the project's words.

```bash
chattrove hooks install     # once; writes one entry to ~/.claude/settings.json and ~/.codex/hooks.json
chattrove brief             # see what an agent would be told here
chattrove hooks remove
```

- The briefing is put together by rule from files on your machine, in about a tenth of a second, and is at most a few hundred words. Nothing new is stored. With nothing to tell, the hook says nothing.
- It runs at the start of a session only, not after `/clear` or a compaction.
- It becomes part of what the agent reads, so it goes to that agent's provider like anything you type. Web chats are in it only if you turned on **Also share my web chats**; `chattrove hooks install --no-web` leaves them out regardless.
- Related web chats are matched by words and labelled as such. The rule is strict on purpose: a chat needs the project's name, or several of its words with one in the title.
- Codex runs a new hook only after you have reviewed it: open Codex and type `/hooks` once.

## 🤖 Give your AI tools your chat history (MCP)

`chattrove mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server. An AI tool that connects to it gets four tools: `search_conversations`, `get_conversation`, `list_recent_conversations` and `get_handoff` (a hand-off note for carrying a conversation on in that tool). All four only read local files and are declared read-only, so a client can run them without asking each time.

<p align="center"><img src="docs/assets/mcp.gif" width="820" alt="A coding agent is asked what was settled in earlier sessions; it calls search_conversations and get_conversation and answers"><br><sub><b>An agent looking things up itself.</b> Drawn from a real run in Claude Code: the question, the calls it made, its answer.</sub></p>

Claude Code:

```bash
claude mcp add chattrove -- node /path/to/chattrove.mjs mcp
```

Codex:

```bash
codex mcp add chattrove -- node /path/to/chattrove.mjs mcp
```

Cursor and other clients that take a JSON entry:

```json
{ "mcpServers": { "chattrove": { "command": "node", "args": ["/path/to/chattrove.mjs", "mcp"] } } }
```

Out of the box it covers Claude Code and Codex sessions. To include your web chats (ChatGPT, Claude, Gemini, DeepSeek, Kimi), keep `chattrove serve` running and tick **Also share my web chats** under Library → Sources → Local sessions. The extension then writes them to a file on that machine (`~/.local/share/chattrove/library.ndjson`), which the MCP server and `chattrove search` read. It is off until you tick it.

## 🔒 Privacy

- No server, no account, no telemetry, no remote code.
- The extension talks to the AI sites you are signed in to, with your own session, to read your own history. Nothing is sent anywhere else.
- Stored: what you typed and what the assistant answered. Tool output, hidden reasoning and attachments are left out.
- "Continue in another AI" only fills the message box. Nothing is sent until you press send.

Full policy and the reason for each permission: [PRIVACY.md](PRIVACY.md).

## ⚙️ How it works

```mermaid
flowchart LR
  subgraph Tabs["Your signed-in tabs"]
    A[ChatGPT] & B[Claude] & C[Gemini] & D[DeepSeek] & E[Kimi]
  end
  F["chattrove serve<br/>Claude Code · Codex"]
  Tabs -->|"site adapter:<br/>list + fetch what changed"| G[("Local library<br/>IndexedDB")]
  F -->|"127.0.0.1 + token"| G
  G --> H["Search engine<br/>word index + optional embeddings"]
  H --> I["Popup<br/>Alt+Shift+F"]
  I -->|Enter| J["Original page,<br/>at the sentence"]
  I -->|"Alt+1…5"| K["New chat in another AI"]
```

Each site is one adapter with two functions, `list()` and `fetch(id)`, that call the same endpoints the site's own page uses. A shared runner handles incremental sync, rate limits and failure reporting. Design notes: [docs/SPEC.md](docs/SPEC.md).

## 🧑‍💻 Add your favourite AI

A new site is about a hundred lines:

1. an adapter in `src/extension/content/` ([`deepseekAdapter.ts`](src/extension/content/deepseekAdapter.ts) is the shortest example),
2. a parser in `src/core/parsers/` with a test,
3. one row in the `SITE` table in [`src/extension/messages.ts`](src/extension/messages.ts), plus the matching lines in `manifest.json` and `build.mjs`.

Jump-to-sentence, continue-here, failure reporting and the UI come for free. Pull requests for Yuanbao, MiniMax, Doubao, Qwen, Grok, Perplexity and Mistral are welcome.

```bash
npm test
```

```bash
npm run e2e
```

`npm run e2e` drives the built extension in headless Chromium, including a simulated sync, a jump, a hand-off and the local server.

## 🔀 Coming from Chatrove (Gemini Vault)?

[Chatrove](https://github.com/vuhuutam459-max/chatrove) (one "t", formerly Gemini Vault) is a separate MIT-licensed project with a similar name: a Python desktop archive and viewer you fill from exports. The two are unrelated. If you kept your history there, you can bring it along:

1. In Chatrove: **Export → JSON archive (transfer)**. Export one account at a time, because the archive does not say which assistant a conversation came from: an account named `ChatGPT` or `Claude` is filed under that assistant here, anything else under Gemini.
2. In ChatTrove: Library → Sources → **Import file…** and pick the `.json`.

Conversations, messages, dates and canvas documents come across. Its AI tags and summaries are not in that archive and do not.

<p align="center"><img src="docs/assets/import.gif" width="820" alt="Importing a Gemini Vault archive in the Library: three conversations imported, then found by search"><br><sub><b>Import as it is.</b> Pick the archive, and its conversations are searchable next to everything else.</sub></p>

As of December 2026, from each project's README:

| | ChatTrove | Chatrove |
|---|---|---|
| Form | Browser extension + CLI + MCP server | Python app with a local web viewer |
| Getting history in | Automatic from your signed-in tabs (ChatGPT, Claude, Gemini, DeepSeek, Kimi), coding sessions from disk | Import of exports (Takeout, `conversations.json`), optional Gemini scraper |
| Back to the original chat, at the sentence | Yes | Not listed in its README |
| Search | Words (accent-insensitive), plus by meaning with an in-browser model | Full-text (SQLite FTS5) |
| Ask the archive | Through any AI tool over MCP | Built in, with a local Ollama model |
| AI tags and summaries | No | Yes (Ollama) |
| Formatted reading, Markdown export | Yes (code blocks, lists; no LaTeX rendering) | Yes (with LaTeX) |

## 🗺️ Roadmap

- [x] MCP server
- [ ] Chrome Web Store release
- [ ] Yuanbao, MiniMax, Doubao, Qwen
- [ ] Firefox
- [ ] Faster first-time indexing for search by meaning (WebGPU)
- [x] Export the whole library as Markdown
- [x] Review Board: one text reviewed by several assistants
- [x] Review Board: reviewers judge each other's comments, names hidden

## ⭐ If it saved you a scroll

Star the repo so the next person with five AI tabs open can find it.

## License

[MIT](LICENSE)
