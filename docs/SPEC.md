# ChatTrove v0.1 spec

## Problem

I remember discussing something with an AI, but not with which one. Finding it
means opening ChatGPT, Claude, Gemini, Claude Code and Codex one by one, and
each has a weak or title-only search.

## Product

A browser extension with one search box over every AI conversation the user
has had. Everything is stored locally in the browser; nothing is uploaded.

## Sources in v0.1

| Source | How conversations get in | History before install |
|---|---|---|
| ChatGPT (web) | content script calls the site's own conversation API with the user's session | yes, full backfill |
| Claude (web) | content script calls the site's own conversation API with the user's session | yes, full backfill |
| Gemini (web) | content script reads the conversation currently open on the page | only chats opened after install |
| Claude Code | `chattrove pack` CLI reads `~/.claude/projects`, writes a bundle, user imports it | yes |
| Codex | `chattrove pack` CLI reads `~/.codex/sessions`, writes a bundle, user imports it | yes |
| Official exports | import ChatGPT / Claude `conversations.json` | yes |

## Data model

- **Conversation**: `id` (`<source>:<nativeId>`), `source`, `nativeId`, `title`,
  `createdAt`, `updatedAt` (ms), optional `url`, optional `project` (working
  directory of a coding session), `messages`.
- **Message**: `role` (`user` | `assistant`), `text`, optional `ts`.

Only what the user typed and what the assistant answered is kept. Tool calls,
tool output, hidden reasoning, injected system text and attachments are
dropped: they are most of the bytes and none of what people remember.

## Search

- Case-insensitive substring match, so Chinese, Japanese and code identifiers
  work without a tokenizer.
- Every query term must appear somewhere in the conversation (title or any
  message). `"quoted phrases"` are one term.
- Ranking: title hits, number of hits, several terms in the same message,
  recency.
- Each result shows the best-matching message with the match highlighted, and
  opens the full conversation with a link back to the original (or the
  `--resume` command for a coding session).

## Seams under test

1. `parse*` functions: raw source format in, `Conversation` out.
2. `search(index, query)`: conversations in, ranked results out.
3. `importText(name, text)`: any supported file in, conversations out.
4. `chattrove pack`: session directories in, bundle file out.

The content scripts (live site APIs, Gemini DOM) are not covered by automated
tests; they are thin wrappers around seam 1.

## Not in v0.1

Semantic search, asking an AI over the history, cross-device sync, Firefox,
other assistants (DeepSeek, Kimi, Doubao, Grok, Perplexity), continuing a
conversation in a different assistant.
