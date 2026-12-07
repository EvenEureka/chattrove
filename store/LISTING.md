# Chrome Web Store listing

Text to paste into the developer dashboard. Screenshots: 1280×800, taken from the built extension.

## Name

ChatTrove: search all your AI chats

## Summary (132 characters max)

Search every AI chat in one box: ChatGPT, Claude, Gemini, DeepSeek, Kimi, Claude Code, Codex. Stored locally, never uploaded.

## Category

Productivity → Tools

## Description

You remember discussing it with an AI. You don't remember which one.

ChatTrove gathers your conversations from ChatGPT, Claude, Gemini, DeepSeek and Kimi into one library in your browser. Press Alt+Shift+F, type a few words, press Enter: you are back in the original conversation, scrolled to the message you were looking for.

• Installs and syncs by itself. Open ChatGPT, Claude, Gemini, DeepSeek or Kimi once; your whole history is indexed, and new conversations are picked up as you go.
• Jumps to the sentence, not just the conversation.
• Search by meaning (optional). Finds the conversation even when you remember the idea and not the words. The model runs inside your browser.
• Continue in another assistant. Alt+1–5 opens a new chat in ChatGPT, Claude, Gemini, DeepSeek or Kimi with the conversation you found already written in the message box.
• Coding sessions too. A small command-line tool brings in Claude Code and Codex sessions, or searches them from the terminal.
• Private by construction. No account, no server, no analytics. Your conversations stay in your browser profile.

Works in Chinese and English; search matches inside words, so Chinese needs no word segmentation.

Open source (MIT): https://github.com/EvenEureka/chattrove

## Single purpose

Search the user's own AI conversation history across assistants and return to the original conversation.

## Permission justifications

- storage, unlimitedStorage: the conversation library is kept locally and can reach hundreds of megabytes.
- scripting: inject the sync script into chat tabs that were open before installation, so the user does not have to reload them.
- offscreen: one hidden document keeps the search index and the optional embedding model in memory.
- activeTab: on the keyboard shortcut, add the search panel (an extension page in a frame) over the current tab. Nothing is read from the page. Chosen instead of broad host access.
- alarms: poll the user's own local `chattrove serve` every five minutes.
- Host access chatgpt.com, claude.ai, gemini.google.com, chat.deepseek.com, www.kimi.com, www.kimi.ai: read the signed-in user's own conversations and scroll to a search hit.
- Host access 127.0.0.1, localhost: fetch local coding sessions from the companion command-line tool; used only after the user enters its address and token.
- Remote code: none. The WebAssembly runtime for the model ships inside the package; only model weights are downloaded, and only after the user opts in.

## Data usage disclosures

- Collects: nothing. No data leaves the device.
- Certifications: not sold to third parties; not used for purposes unrelated to the single purpose; not used for creditworthiness or lending.

## Privacy policy URL

https://github.com/EvenEureka/chattrove/blob/main/PRIVACY.md

## Before submitting

1. Create the public repository so the privacy policy URL resolves.
2. Take 3 screenshots: the popup with results, a jump highlighted in the original page, the Library page.
3. Upload `chattrove-<version>.zip` (the contents of `dist/extension`).
