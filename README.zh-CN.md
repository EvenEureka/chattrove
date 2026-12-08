<div align="center">

<img src="docs/assets/logo.png" width="96" alt="ChatTrove logo">

# ChatTrove

### 一个搜索框，一份共享记忆，覆盖你用的每一个 AI。

**新功能：自动简报（Auto-Brief）。** 打开 Codex，它已经知道 Claude Code 昨天在这里做了什么。不用换手，不用粘贴，不用上传。

**新功能：多方评审（Review Board）。** 简历只贴一次，Claude、ChatGPT、Gemini 各审一遍，意见直接钉在你的原句上，你逐条采纳或否决。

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

<img src="docs/assets/demo.gif" width="880" alt="按快捷键，输入你记得的词，回车：ChatTrove 打开原对话并定位到命中的那句话">

<sub>用真实插件录制，对话内容为演示数据，页面为示意用的聊天页。</sub>

</div>

## 🧭 自动简报：别再向每个 AI 重新解释你的项目

昨天你和 Claude Code 干了一下午。今天打开 Codex，它什么都不知道。于是你从头解释一遍，或者到处找东西粘贴。

**有了自动简报，每个编程 agent 开工时就已经了解情况**：这个目录里开过哪些会话（不论哪个工具）、最后问了什么、做到哪停下的，以及你在 ChatGPT、Claude、Gemini 里哪些对话讲的是同一件事。

<p align="center"><img src="docs/assets/brief.gif" width="860" alt="新开的 Claude Code 会话对之前的工作一无所知。运行一次 chattrove hooks install 之后，Codex 和 Claude Code 一开工就知道对方在这个目录做过什么"></p>

```bash
chattrove hooks install    # 只需一次，全部设置就这一条
```

| | |
|---|---|
| **零步骤** | 不用触发、不用搜索、不用粘贴。你发第一条消息之前，agent 已经读完简报。 |
| **直接用你已有的历史** | 它读的是 Claude Code 和 Codex 本来就保存的会话文件。不需要事先开启任何记录，昨天的工作从第一次运行起就算数。 |
| **网页对话也算** | ChatGPT、Claude、Gemini、DeepSeek、Kimi 里和这个项目有关的对话，会和编程会话列在一起。 |
| **不需要多信任任何东西** | 没有账号，没有云端，没有额外的数据库。在本机按规则生成，约十分之一秒。开源，MIT 协议。 |
| **真实测过** | 问同一个问题，且不许读文件：没装的 Claude Code 回答“I know nothing”；装了的 Codex 0.160 和 Claude Code 都说出了对方的进度、待办和约束。 |

[工作方式，以及什么内容会发到哪里 →](#-每次开工都知道之前发生了什么)

## 📝 多方评审：一份文字，三个审阅者，一个页面

你想让 Claude、ChatGPT 和 Gemini 都检查一遍简历或自我介绍。这意味着同一份文字要贴三次，读三份各说各的长回复，最后再把它们全部复制进一个对话里才能改稿。

**用多方评审，只贴一次，在一个页面上做完所有决定。** 同一份请求会放进每个 AI 的输入框。他们的意见回来后钉在各自针对的原文上，越多审阅者指向同一处，颜色越深。你逐条采纳或否决，最后只有一条指令交给负责改稿的那个 AI。

<p align="center"><img src="docs/assets/review.gif" width="860" alt="在 ChatTrove 对话库里把自我介绍贴一次；同一份请求出现在 ChatGPT、Claude、Gemini 的输入框里；他们的意见显示在原文上，共识越多颜色越深；逐条采纳或否决；一条指令写进 Claude 的输入框；下一轮带上已否决的意见；统计显示你采纳了谁的意见"></p>

| | |
|---|---|
| **只贴一次** | 对话库 → **多方评审**。请求会写进你所选每个 AI 的新对话里。发送键由你来按，ChatTrove 从不代发。 |
| **意见钉在原句上** | 请求要求每个审阅者先引用意见所针对的原文。ChatTrove 在你的文字里找到这段引用，把意见放在那里。三家都指出的句子比只有一家指出的颜色更深。 |
| **先决定，再发一条指令** | 逐条采纳或否决，也可以一键采纳两家以上都提到的意见。“把决定交给”会写出一条说明：落实这些，不动那些，其他地方不改。两家针对同一句话的意见合成一条。 |
| **审阅者记得你说过“不”** | 下一轮从改稿开始（自动填入），并告诉每个审阅者你已经否决过哪些意见。 |
| **匿名互评** | 一键让每个审阅者评价其他人的意见，发给它的内容里只有“审阅者 A”“审阅者 B”。他们的表态会落在每条意见上：谁同意，谁反对，理由是什么。“有争议”筛出被别的审阅者质疑过的意见。 |
| **你自己的成绩单** | 统计你更常采纳谁的意见，以及谁发现了别人没发现的问题。 |
| **用你的订阅，在你的电脑上** | 在你已登录的官方网页里运行，不需要 API key。意见靠浏览器里的字符串匹配归位，合并过程不调用任何模型。 |
| **真实测试过** | 在沙盒里跑了完整的评审：真实扩展、可以按发送的仿真 ChatGPT 和 Claude 站点、真实模型作答（`scripts/sandbox-review.mjs`）。所有针对具体句子的意见都落在原词上（18 条中的 18 条，另一次是 19 条中的 19 条）。改稿没有动被否决的句子，第二轮两家也都没有再提。互评时，每个模型收到的对方意见里没有任何名字，21 条表态全部落在正确的意见上。在真实的 chatgpt.com、claude.ai、gemini.google.com 上，请求完整填入输入框，只有一份，没有发出。 |

<p align="center"><img src="docs/assets/crosscheck.gif" width="860" alt="在评审页面点互评，其他审阅者的意见以“审阅者 A”“审阅者 B”的名义放进 ChatGPT 的输入框；三家的表态随后显示在每条意见上；“有争议”筛出被质疑过的意见"><br><sub><b>匿名互评。</b> 每个审阅者在不知道意见出自谁的情况下评价别人的意见。</sub></p>

## 🤔 痛点

几个月前你问过 AI 这个问题，回答得很好。但是是哪个 AI 来着？

于是你打开 ChatGPT 往下翻，再翻 Claude，再翻 Gemini、DeepSeek、Kimi。每一家有自己的历史、自己的搜索，互相不知道对方的存在。终端里的编程会话更是完全搜不到。而每换一个工具，新的那个都从零开始。

**ChatTrove 把这些对话全部放到一个搜索框后面，把你送回原对话里的那一句话，并让每个编程 agent 知道其他 agent 已经做了什么。**

## ✨ 功能

<table>
<tr>
<td width="50%" valign="top">

### 🧭 自动简报：开工就知情的 agent
运行一次 `chattrove hooks install`，之后 Claude Code 和 Codex 每次开新会话都会先拿到当前目录的简报：两个工具最近的会话、各自停在哪、相关的网页对话。没有换手这一步。

### 📝 多方评审：几个 AI，一个页面
文字只贴一次，让 ChatGPT、Claude、Gemini 一起审。每条意见钉在它针对的原文上；你采纳或否决，最后一条指令交给负责改稿的 AI。

### 🔎 一个框，搜所有 AI
`Alt+Shift+F` 在当前网页上方弹出搜索面板。敲几个词，七个助手的结果一起出来；选中某条时，右侧直接显示命中那句话的上下文，不用打开就能确认。

### 🎯 精确到句
原对话打开后自动滚动到命中的那条消息并高亮。只渲染可见区域的页面也能定位：插件会逐屏查找直到那条消息出现。

### 🔁 换个 AI 接着聊
Claude 聊到一半额度用完，或者想换一家问问？`Alt+1…5` 在 ChatGPT、Claude、Gemini、DeepSeek、Kimi 里新开对话，输入框里是一份交接说明：最初的目标、中途提过的要求、最后几轮原文。`Shift+Enter` 把同样的要点插入你正在聊的对话。`chattrove continue` 让 Claude Code 和 Codex 互相接力。发送由你来按。也可以连这一步都省掉：运行一次 `chattrove hooks install`，之后 Claude Code 和 Codex 每次开工就已经知道对方在这个目录做过什么。

</td>
<td width="50%" valign="top">

### 🧠 按意思搜索
只记得大概意思、不记得原话？打开内置的多语言模型，用自己的话去问。模型在浏览器本地运行。

### 🤖 让你的 AI 工具读到这份记忆（MCP）
`chattrove mcp` 让 Claude Code、Cursor、Codex 能搜索并阅读你和**任何**助手聊过的内容。“帮我找找我和 ChatGPT 讨论重试 bug 的那次”变成一次工具调用。

### 💻 编程会话也能搜
`chattrove search` 在终端里搜 Claude Code 和 Codex 会话，并给出恢复命令；`chattrove serve` 让插件自动拉取它们。

### 🔒 数据不出本机
没有账号、没有服务器、没有统计。对话库存在你的浏览器里，一个按钮即可全部删除。

</td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/assets/meaning.png" alt="按意思搜索"></td>
<td width="50%"><img src="docs/assets/jump.png" alt="跳到命中的那句话"></td>
</tr>
<tr>
<td align="center"><sub><b>按意思搜索。</b>输入的词在这些对话里一个都没出现。</sub></td>
<td align="center"><sub><b>精确到句。</b>命中的消息在原页面里被框出。</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/library.png" alt="对话库页面"></td>
</tr>
<tr>
<td colspan="2" align="center"><sub><b>对话库页面。</b>不离开搜索就能读完整段对话。</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/looks.gif" alt="对话库概览，浅色、深色和几种主题色"></td>
</tr>
<tr>
<td colspan="2" align="center"><sub><b>你的概览，你的配色。</b> 总数、各家占比、最近 26 周的活跃图、标题高频词；浅色或深色，五种主题色。全部在本机浏览器里计算。</sub></td>
</tr>
</table>

## 🧩 支持的助手

| 助手 | 全量历史 | 精确到句 | 在这里接着聊 | 数据怎么进来 |
|---|:---:|:---:|:---:|---|
| ChatGPT（含 Projects） | ✅ | ✅ | ✅ | 自动，从你已登录的标签页同步 |
| Claude | ✅ | ✅ | ✅ | 自动，从你已登录的标签页同步 |
| Gemini | ✅ | ✅ | ✅ | 自动，从你已登录的标签页同步 |
| DeepSeek | ✅ | ✅ | ✅ | 自动，从你已登录的标签页同步 |
| Kimi（kimi.com、kimi.ai） | ✅ | ✅ | ✅ | 自动，从你已登录的标签页同步 |
| Claude Code | ✅ | 恢复命令 | — | `chattrove serve` 或终端搜索 |
| Codex | ✅ | 恢复命令 | — | `chattrove serve` 或终端搜索 |

每个助手都在真实登录账号上验证过（Kimi 验证的是 kimi.ai），具体数字见[更新日志](CHANGELOG.md)。接下来：腾讯元宝、MiniMax、豆包。[新增一个站点](#-接入你常用的-ai)只需要一个小文件。

## 🚀 快速开始

支持 Chromium 内核浏览器（Chrome、Edge、Brave、Arc）。

1. 在[最新 Release](https://github.com/EvenEureka/chattrove/releases/latest) 下载 `chattrove-extension-<版本>.zip` 并解压。
2. 打开 `chrome://extensions`，打开**开发者模式**，点**加载已解压的扩展程序**，选择解压出的文件夹。

这样就装好了。把你常用的 AI 标签页打开一次，历史会自动同步：几百条对话首次需要几分钟，之后每次只要几秒。

## ⌨️ 用法

| 按键 | 作用 |
|---|---|
| `Alt+Shift+F` | 在当前页面上方弹出搜索面板（浏览器保护的页面上改为工具栏弹窗） |
| `Esc` | 关闭面板 |
| `Enter` | 回到原对话并定位到命中的消息；编程会话则复制恢复命令 |
| `Ctrl/⌘ + Enter` | 在对话库页面阅读全文 |
| `Alt + 1…5` | 带着交接说明，在 ChatGPT / Claude / Gemini / DeepSeek / Kimi 里接着聊 |
| `Shift + Enter` | 把它的要点作为背景，插入当前页面的输入框（任何网站） |
| `↑` `↓` | 在结果间移动 |

搜索技巧：多个词要求同时出现；加 `"引号"` 为精确短语；中文不需要分词；输入 ChatGPT 项目名可找到该项目下的对话；搜索框下方的彩色标签可以开关某个助手。

对话库页面在没有打开对话时显示概览：对话和消息总数、各家占比、最近 26 周的活跃图、标题里反复出现的词。对话库 → 数据来源 → 外观 可以选浅色或深色，以及五种主题色。

**导出 Markdown。** 打开的对话上有 **存为 Markdown**；对话库 → 数据来源 → **全部导出为 Markdown（.zip）** 把整个库写出来，每个助手一个文件夹。文件是带一小段头信息的普通 Markdown，放进 Obsidian、git 或别处都行。

<p align="center"><img src="docs/assets/export.gif" width="820" alt="存为 Markdown 把一条对话写成笔记；导出全部生成一个 zip，每个助手一个文件夹"><br><sub><b>把对话变成文件。</b> 图中的笔记和 zip 清单就是扩展写出的文件。</sub></p>

**按意思搜索**默认关闭：对话库 → 来源 → 打开。首次下载 118 MB 模型，之后全部在本地运行。

**同步出问题时**（这些网站会不时改内部接口），工具栏图标出现红色标记，对话库页面写明是哪个站、什么原因，不会悄悄失败。

<details>
<summary>从源码构建</summary>

需要 Node 22.18 以上。

```bash
git clone https://github.com/EvenEureka/chattrove.git
```

```bash
cd chattrove && npm install && npm run build
```

按上面的方法加载 `dist/extension`。命令行工具是 `dist/chattrove.mjs`。

</details>

## 💻 编程会话（Claude Code、Codex）

它们以文件形式存在你运行它们的机器上。子智能体和脚本跑出来的会话会被跳过，留下的是你自己敲的。

命令行工具只有一个文件 `chattrove.mjs`，在 [Release 页面](https://github.com/EvenEureka/chattrove/releases/latest)下载，只需要 Node 20 以上。

在终端里直接搜，无需任何设置：

```bash
node chattrove.mjs search qsub Eqw
```

让它们和网页对话一起出现在插件里：

```bash
node chattrove.mjs serve
```

它会打印一个地址和一个令牌，填进 对话库 → 来源 → 本机会话。插件每 5 分钟拉取一次新会话。服务只监听 `127.0.0.1`。会话在远程机器上？先转发端口：

```bash
ssh -L 8765:127.0.0.1:8765 your-host
```

## 🔁 带着记忆换手

在一个助手那里卡住的对话，可以带着前面的内容到另一个助手那里继续。

| 从哪到哪 | 怎么做 |
|---|---|
| 任意已保存的对话 → ChatGPT、Claude、Gemini、DeepSeek、Kimi 的新对话 | 搜到它，`Alt + 1…5` |
| 任意已保存的对话 → 你正在聊的对话（任何网站） | 在那个页面呼出面板，搜到它，`Shift + Enter` |
| Claude Code ⇄ Codex | 在项目目录里 `chattrove continue --last --in codex`（或 `--in claude`） |
| 任意对话 → 接了 MCP 服务的 AI 工具 | 让它接着做；它会调用 `get_handoff`，需要细节时用 `get_conversation` 读原文 |

<table>
<tr>
<td width="50%"><img src="docs/assets/handoff.gif" alt="搜到一条对话，按 Alt+2，Claude 里打开新对话，交接说明已写进输入框"></td>
<td width="50%"><img src="docs/assets/insert.gif" alt="在聊天页面呼出面板，搜到以前的对话，按 Shift+Enter，要点写进输入框"></td>
</tr>
<tr>
<td align="center"><sub><b>交给另一个助手。</b> <code>Alt + 2</code> 在 Claude 里开一个新对话，说明已经写好，由你按发送。</sub></td>
<td align="center"><sub><b>加进正在聊的对话。</b> <code>Shift + Enter</code> 把以前那段对话作为背景写进输入框，不会替你发送。</sub></td>
</tr>
</table>

```bash
chattrove continue --last --in codex      # 这个目录里最近的 Claude Code 会话，交给 Codex 继续
chattrove continue "retry logic" --in claude
chattrove continue "kalman gain"          # 只打印交接说明，贴到哪里都行
```

<p align="center"><img src="docs/assets/continue.gif" width="820" alt="chattrove continue --last --in codex 带着交接说明启动 Codex，Codex 复述了 Claude Code 定下的内容"><br><sub><b>昨天 Claude Code，今天 Codex。</b> 按一次真实运行重绘：这条命令带着这份说明启动了 Codex 0.160，这是 Codex 的回答。</sub></p>

交接说明在本机按规则生成：最初的请求、之后每个请求连同对应回答的第一句、最后几条消息的原文，并要求新助手先复述已定下来的内容再继续。短对话整段带过去。生成过程不调用任何模型，也不会替你发送。网页对话之后无法回查原文；接了 MCP 服务的编程 agent 可以。

每份说明带一行标记，写明它接续的是哪条对话。新对话同步进来后，对话库会显示对话链：**接续自** 和 **后续对话**，跨助手。第三段接力的说明里带着整条链：更早的每段对话，从最早开始，各附上当时最初的请求。

<p align="center"><img src="docs/assets/chain.gif" width="820" alt="对话库里，Codex 会话显示它接续的 Claude Code 会话，后者也指向前者"><br><sub><b>对话库里的接力链。</b> 每段会话都连着前一段和后一段。</sub></p>

## 🧭 每次开工都知道之前发生了什么

换工具不该等于把项目重新解释一遍。装上启动钩子后，Claude Code 和 Codex 每次开新会话，都会先拿到一段关于当前目录的简报：这个目录里最近的几次会话（不论哪个工具）、最后一次请求是什么、最后一次回答是怎么开头的，以及和项目用词相同的网页对话。

```bash
chattrove hooks install     # 只需一次；在 ~/.claude/settings.json 和 ~/.codex/hooks.json 各写一条
chattrove brief             # 看看 agent 在这个目录会被告知什么
chattrove hooks remove
```

- 简报在本机按规则从已有文件生成，大约十分之一秒，最多几百个词。不新增任何存储。没有可说的内容时，钩子什么都不输出。
- 只在会话开始时运行，`/clear` 或压缩上下文之后不运行。
- 简报会成为 agent 读到的内容，所以和你输入的任何文字一样会发给该 agent 的服务商。只有当你勾选了 **同时共享网页对话**，网页对话才会出现在简报里；`chattrove hooks install --no-web` 则无论如何都不带。
- 相关网页对话按用词匹配，并在简报里如实标注。规则故意从严：要么出现项目名，要么命中项目的多个用词且其中一个在标题里。
- Codex 只在你审阅过之后才运行新钩子：打开 Codex，输入一次 `/hooks`。

## 🤖 把聊天历史交给你的 AI 工具（MCP）

`chattrove mcp` 是一个 [Model Context Protocol](https://modelcontextprotocol.io) 服务。连接它的 AI 工具会得到四个工具：`search_conversations`、`get_conversation`、`list_recent_conversations`、`get_handoff`（一份交接说明，用来在该工具里接着做）。四个工具都只读本机文件，并且声明为只读，客户端可以不必每次询问。

<p align="center"><img src="docs/assets/mcp.gif" width="820" alt="问编程 agent 之前的会话里定了什么；它调用 search_conversations 和 get_conversation 后回答"><br><sub><b>agent 自己去查。</b> 按 Claude Code 里的一次真实运行重绘：问题、它发起的调用、它的回答。</sub></p>

Claude Code：

```bash
claude mcp add chattrove -- node /path/to/chattrove.mjs mcp
```

Codex：

```bash
codex mcp add chattrove -- node /path/to/chattrove.mjs mcp
```

Cursor 等使用 JSON 配置的客户端：

```json
{ "mcpServers": { "chattrove": { "command": "node", "args": ["/path/to/chattrove.mjs", "mcp"] } } }
```

默认覆盖 Claude Code 和 Codex 会话。要把网页对话（ChatGPT、Claude、Gemini、DeepSeek、Kimi）也包括进来，保持 `chattrove serve` 运行，并在 对话库 → 来源 → 本机会话 里勾选**同时共享网页对话**。插件会把它们写到那台机器上的一个文件（`~/.local/share/chattrove/library.ndjson`），MCP 服务和 `chattrove search` 都从这里读。不勾选就不会共享。

## 🔒 隐私

- 没有服务器、没有账号、没有遥测、不加载远程代码。
- 插件只用你自己的登录态，向你已登录的 AI 网站读取你自己的历史，不向其他任何地方发送数据。
- 只保存你输入的内容和助手的回答；工具输出、隐藏的思考过程和附件都不保存。
- “接着聊”只是把内容写进输入框，你按发送之前什么都不会发出去。

完整政策和每项权限的用途见 [PRIVACY.md](PRIVACY.md)。

## ⚙️ 工作原理

```mermaid
flowchart LR
  subgraph Tabs["你已登录的标签页"]
    A[ChatGPT] & B[Claude] & C[Gemini] & D[DeepSeek] & E[Kimi]
  end
  F["chattrove serve<br/>Claude Code · Codex"]
  Tabs -->|"站点适配器：<br/>列出并拉取有变化的对话"| G[("本地对话库<br/>IndexedDB")]
  F -->|"127.0.0.1 + 令牌"| G
  G --> H["搜索引擎<br/>词索引 + 可选的向量"]
  H --> I["弹窗<br/>Alt+Shift+F"]
  I -->|回车| J["原页面，<br/>定位到那句话"]
  I -->|"Alt+1…5"| K["在另一个 AI 新开对话"]
```

每个站点是一个适配器，只有 `list()` 和 `fetch(id)` 两个函数，调用的是该网站页面自己在用的接口。增量同步、限流和失败提示由公共部分统一处理。设计说明见 [docs/SPEC.md](docs/SPEC.md)。

## 🧑‍💻 接入你常用的 AI

新增一个站点大约一百行代码：

1. 在 `src/extension/content/` 写一个适配器（最短的例子是 [`deepseekAdapter.ts`](src/extension/content/deepseekAdapter.ts)）；
2. 在 `src/core/parsers/` 写一个解析器和它的测试；
3. 在 [`src/extension/messages.ts`](src/extension/messages.ts) 的 `SITE` 表里加一行，并在 `manifest.json` 和 `build.mjs` 里加上对应的行。

精确到句、接着聊、失败提示和界面都自动具备。欢迎为腾讯元宝、MiniMax、豆包、通义千问、Grok、Perplexity、Mistral 提 PR。

```bash
npm test
```

```bash
npm run e2e
```

`npm run e2e` 在无头 Chromium 里驱动构建好的插件，覆盖模拟同步、跳转、接着聊和本机服务。

## 🔀 从 Chatrove（Gemini Vault）迁移过来？

[Chatrove](https://github.com/vuhuutam459-max/chatrove)（一个 t，原名 Gemini Vault）是另一个名字相近的 MIT 开源项目：一个 Python 桌面存档和阅读器，数据靠导入官方导出文件。两个项目没有关系。如果你的历史存在那里，可以直接带过来：

1. 在 Chatrove 里：**Export → JSON archive (transfer)**。请按账号分别导出，因为存档里不记录每条对话来自哪个助手：名为 `ChatGPT` 或 `Claude` 的账号会归到对应助手，其余归到 Gemini。
2. 在 ChatTrove 里：对话库 → 数据来源 → **导入文件…**，选那个 `.json`。

对话、消息、日期和 Canvas 文档都会带过来。它的 AI 标签和摘要不在存档里，带不过来。

<p align="center"><img src="docs/assets/import.gif" width="820" alt="在对话库里导入 Gemini Vault 存档：导入 3 个对话，随后能搜到"><br><sub><b>原样导入。</b> 选中存档，里面的对话就和其他对话一起可搜。</sub></p>

以下对比依据两个项目 2026 年 12 月的 README：

| | ChatTrove | Chatrove |
|---|---|---|
| 形态 | 浏览器插件 + 命令行 + MCP 服务 | Python 程序 + 本地网页阅读器 |
| 数据怎么进来 | 从已登录的标签页自动同步（ChatGPT、Claude、Gemini、DeepSeek、Kimi），编程会话从磁盘读取 | 导入导出文件（Takeout、`conversations.json`），可选的 Gemini 抓取器 |
| 回到原对话并定位到那句话 | 有 | 它的 README 里没有提到 |
| 搜索 | 关键词（忽略重音符号），加浏览器内模型的语义搜索 | 全文检索（SQLite FTS5） |
| 向存档提问 | 通过任意 AI 工具走 MCP | 内置，用本地 Ollama 模型 |
| AI 标签和摘要 | 无 | 有（Ollama） |
| 排版阅读、导出 Markdown | 有（代码块、列表；不渲染 LaTeX） | 有（含 LaTeX） |

## 🗺️ 路线图

- [x] MCP 服务
- [ ] 上架 Chrome 应用商店
- [ ] 腾讯元宝、MiniMax、豆包、通义千问
- [ ] Firefox
- [ ] 用 WebGPU 加快“按意思搜索”的首次建索引
- [x] 把整个对话库导出为 Markdown
- [x] 多方评审：一份文字交给几个 AI 一起审
- [x] 多方评审：审阅者匿名互评彼此的意见

## ⭐ 如果它帮你省下了一次翻找

点个 Star，让下一个同时开着五个 AI 标签页的人也能找到它。

## 许可证

[MIT](LICENSE)
