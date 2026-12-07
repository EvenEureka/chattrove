# ChatTrove privacy policy

Last updated: 2026-12-06

ChatTrove has no server and no account. The extension does not collect, transmit or sell any data.

## What the extension reads

- On chatgpt.com, claude.ai, gemini.google.com, chat.deepseek.com, www.kimi.com and www.kimi.ai it reads your own conversation history, using the session you are already signed in with, through the same requests those pages make for themselves.
- If you connect it to `chattrove serve`, it reads your Claude Code and Codex sessions from that program on your own machine (address 127.0.0.1), using a token you enter.
- Files you import by hand.

## Where it goes

Everything is stored in the extension's own storage (IndexedDB) inside your browser profile, on your computer. Only the text you typed and the assistant's answers are kept; tool output, hidden reasoning and attachments are not.

## Network requests the extension makes

| To | When | What is sent |
|---|---|---|
| chatgpt.com, claude.ai, gemini.google.com, chat.deepseek.com, www.kimi.com, www.kimi.ai | While a tab of that site is open | Requests for your own history, with your existing sign-in. Nothing from other sites. |
| 127.0.0.1 / localhost | Only after you set up Local sessions | The token you entered; your web conversations too, if you ticked sharing. |
| huggingface.co | Only if you turn on Search by meaning, once | A download of a public model file (about 118 MB). No conversation text and no query is sent; the model then runs inside the browser. |

There is no analytics, no telemetry and no remote code.

## Sharing web chats with your own machine (optional)

If you tick **Also share my web chats** under Local sessions, the extension sends your web conversations to the `chattrove serve` program you connected, which writes them to a file on the machine where it runs, so that terminal search and the MCP server can read them. This is off by default. If you reach that program through an SSH tunnel, the file is on the remote machine.

## "Continue in another assistant"

This writes a past conversation into the message box of the assistant you choose. It is sent to that assistant only when you press send yourself.

## Deleting your data

Library page → Sources → **Delete all local data**, or remove the extension.

## Permissions

| Permission | Why |
|---|---|
| `storage`, `unlimitedStorage` | Keep the conversation library on your computer. |
| `scripting` | Start syncing in chat tabs that were already open when the extension was installed. |
| `offscreen` | Keep the search index (and the optional model) in memory so the popup opens fast. |
| `activeTab` | Show the search panel over the page in front when you press the shortcut. This gives access to that one tab at that moment; ChatTrove adds its panel and reads nothing from the page. It is not access to all websites. |
| `alarms` | Ask `chattrove serve` for new sessions every few minutes. |
| Site access to the chat sites | Read your history there and scroll to the message you searched for. |
| Site access to 127.0.0.1 / localhost | Talk to `chattrove serve` on your own machine. |

## Contact

Open an issue at https://github.com/EvenEureka/chattrove/issues.
