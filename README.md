# ChatTrove

One search box for every conversation you have had with an AI.

You remember discussing something with an AI, but not with which one. ChatTrove
collects your conversations from ChatGPT, Claude, Gemini, Claude Code and Codex
into one local library in your browser and searches all of them at once.
Nothing is uploaded anywhere.

中文说明见[下方](#中文说明)。

## What it covers

| Assistant | How conversations get in | Older history |
|---|---|---|
| ChatGPT (web) | Synced from your signed-in tab | Yes |
| Claude (web) | Synced from your signed-in tab | Yes |
| Gemini (web) | Saved when you open a chat | Only chats opened after install |
| Claude Code | `pack` command, then import | Yes |
| Codex | `pack` command, then import | Yes |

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
| Up / Down | Move through results. |

Every word must appear in the conversation; put a phrase in `"quotes"` to match
it exactly; the coloured dots at the bottom switch assistants on and off.

Where conversations come from:

1. **ChatGPT and Claude**: nothing to do. Sync starts when you install the
   extension with those sites open, and again each time you visit them. The
   first sync downloads your whole history (a few minutes for several hundred
   conversations); later ones only fetch what changed.
2. **Gemini**: chats in the sidebar are saved by title right away; a chat's
   text is saved when you open it.
3. **Claude Code and Codex**: on the machine that holds the sessions, run

   ```bash
   node dist/chattrove-pack.mjs --out chattrove-bundle.ndjson.gz
   ```

   and drop the file onto the Library page. Useful options:
   `--since 2026-01-01`, `--no-codex`, `--no-claude`. Sessions run by subagents or
   scripts are left out unless you add `--include-subagents` / `--include-automated`.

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

## Limits in 0.2.0

- ChatGPT and Claude sync relies on the endpoints those web apps use for
  themselves; they are undocumented and can change.
- ChatGPT conversations inside Projects are not listed yet.
- Gemini capture depends on the page's markup, and a Gemini chat's text is only saved once it has been opened.
- The popup shortcut can be changed at `chrome://extensions/shortcuts`.
- Chrome and Chromium browsers only.

## 中文说明

ChatTrove 把你在 ChatGPT、Claude、Gemini、Claude Code、Codex 里的对话汇集到浏览器本地的一个库里，用一个搜索框同时搜索全部对话。数据只保存在本机浏览器，不上传。

- **用法**：按 Alt+Shift+F（或点工具栏图标），输入，回车跳回原对话；Ctrl/Cmd+回车在“对话库”页面阅读全文。
- **ChatGPT、Claude**：不用操作，安装后打开这两个网站就会自动同步，首次会拉取全部历史。
- **Gemini**：侧栏里的对话先按标题保存，打开过的对话保存全文。
- **Claude Code、Codex**：在保存会话的机器上运行上面的 `pack` 命令，把生成的文件拖进“对话库”页面。
- **搜索**：按子串匹配，中文不需要分词；多个词要求同时出现；加引号为精确短语。

## License

MIT
