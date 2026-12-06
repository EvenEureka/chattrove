# ChatTrove

One search box for every conversation you have had with an AI.

You remember discussing something with an AI, but not with which one. ChatTrove
collects your conversations from ChatGPT, Claude, Gemini, DeepSeek, Kimi, Claude Code and Codex
into one local library in your browser and searches all of them at once.
Nothing is uploaded anywhere.

中文说明见[下方](#中文说明)。

## What it covers

| Assistant | How conversations get in | Whole history |
|---|---|---|
| ChatGPT (web), including Projects | Synced from your signed-in tab | Yes |
| Claude (web) | Synced from your signed-in tab | Yes |
| Gemini (web) | Synced from your signed-in tab | Yes |
| DeepSeek (web) | Synced from your signed-in tab | Yes |
| Kimi (www.kimi.com and www.kimi.ai) | Synced from your signed-in tab | Yes |
| Claude Code | Pulled from `chattrove serve`, or searched in the terminal | Yes |
| Codex | Pulled from `chattrove serve`, or searched in the terminal | Yes |

Official `conversations.json` exports from ChatGPT and Claude can also be imported.

## Install (from source)

Requires Node 22.18 or newer.

```bash
npm install
```

```bash
npm run build
```

Then in Chrome: open `chrome://extensions`, turn on **Developer mode**, choose
**Load unpacked**, and select the `dist/extension` folder.

## Use

Press **Alt+Shift+F** (or click the ChatTrove icon), type, press **Enter**.

| Key | What it does |
|---|---|
| Enter | Go back to the original conversation, scrolled to the message that matched. For a Claude Code or Codex session, copy its resume command. |
| Ctrl/Cmd + Enter | Read the conversation in the Library page. |
| Alt + 1 … 5 | Continue the conversation in ChatGPT / Claude / Gemini / DeepSeek / Kimi: a new chat opens with it written in the message box. Nothing is sent until you press send. |
| Up / Down | Move through results. |

Every word must appear in the conversation; put a phrase in `"quotes"` to match
it exactly; a ChatGPT project's name finds its conversations; the coloured dots
at the bottom switch assistants on and off.

**Sync** needs nothing from you. It starts when you install the extension with
the chat sites open, and again each time you visit them. The first sync
downloads your whole history (a few minutes for several hundred conversations);
later ones only fetch what changed. If a site's sync fails, the toolbar icon
shows a red mark and the Library page says why.

**Search by meaning** (optional): Library → Sources → turn it on. It downloads a
118 MB model once and then runs in the browser. Conversations about the same
thing appear under "About the same thing", after the word matches.

## Coding sessions (Claude Code, Codex)

These live in files on the machine where you ran them, so a small command-line
tool reads them. It skips sessions run by subagents or scripts.

Search from the terminal, with nothing to set up:

```bash
node dist/chattrove.mjs search qsub Eqw
```

Each result comes with the command that resumes it.

To have them in the extension next to the web chats, leave this running:

```bash
node dist/chattrove.mjs serve
```

It prints an address and a token; enter both in Library → Sources → Local
sessions. The extension then asks for new sessions every five minutes. The
server listens on 127.0.0.1 only. When the sessions are on a remote machine,
forward the port first:

```bash
ssh -L 8765:127.0.0.1:8765 your-host
```

`node dist/chattrove.mjs pack` still writes a bundle file to import by hand.

## What is stored

Only what you typed and what the assistant answered. Tool calls, tool output,
hidden reasoning and attachments are left out. Everything lives in the
extension's IndexedDB in your browser profile; **Delete all local data**
removes it.

## Development

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run e2e
```

`npm run e2e` loads the built extension in headless Chromium (set `CHROME_PATH`
if Playwright's Chromium is not installed). Design notes are in
[docs/SPEC.md](docs/SPEC.md).

## Limits

- Sync relies on the endpoints the three web apps use for themselves; they are
  undocumented and can change. When one does, the red mark appears.
- Yuanbao (Hunyuan), MiniMax and Doubao are not supported yet. Adding a site takes one adapter file
  (list conversations, fetch one) plus a row in `src/extension/messages.ts`; see `deepseekAdapter.ts`.
- Search by meaning indexes on the CPU; a library of several hundred
  conversations takes minutes the first time.
- The popup shortcut can be changed at `chrome://extensions/shortcuts`.
- Chrome and Chromium browsers only.

Privacy: [PRIVACY.md](PRIVACY.md).

## 中文说明

ChatTrove 把你在 ChatGPT、Claude、Gemini、DeepSeek、Kimi、Claude Code、Codex 里的对话汇集到浏览器本地的一个库里，用一个搜索框同时搜索全部对话。数据只保存在本机浏览器，不上传。

- **用法**：按 Alt+Shift+F（或点工具栏图标），输入，回车跳回原对话并滚动到命中的那句话；Ctrl/Cmd+回车在“对话库”页面阅读全文。
- **在另一个 AI 里继续**：Alt+1…5 分别在 ChatGPT / Claude / Gemini / DeepSeek / Kimi 新开对话，并把找到的对话写进输入框，由你自己按发送。
- **同步**：不用操作。安装后打开 ChatGPT、Claude、Gemini、DeepSeek、Kimi 就会自动同步全部历史（含 ChatGPT 的 Projects）。同步失败时工具栏图标出现红色标记，“对话库”页面写明原因。
- **按意思搜索**（可选）：在“对话库 → 来源”里打开，首次下载 118 MB 模型，之后在浏览器本地运行。
- **Claude Code、Codex**：在保存会话的机器上运行 `node dist/chattrove.mjs search 关键词` 直接在终端里搜；或运行 `node dist/chattrove.mjs serve`，把它打印的地址和令牌填进“对话库 → 来源 → 本机会话”，扩展每 5 分钟自动拉取。会话在远程机器上时先用 `ssh -L 8765:127.0.0.1:8765 主机` 转发端口。
- **搜索**：按子串匹配，中文不需要分词；多个词要求同时出现；加引号为精确短语。

## License

MIT
