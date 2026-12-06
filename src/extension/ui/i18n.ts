const zh = (typeof navigator !== "undefined" ? navigator.language : "en").toLowerCase().startsWith("zh");

const STRINGS = {
  placeholder: ["Search everything you ever discussed with an AI…", "搜索你和任何 AI 聊过的内容…"],
  manage: ["Sources", "数据来源"],
  import: ["Import file…", "导入文件…"],
  clear: ["Delete all local data", "清空本地数据"],
  clearConfirm: ["Delete every conversation stored by ChatTrove in this browser?", "确定清空 ChatTrove 在此浏览器中保存的全部对话吗？"],
  sync: ["Sync now", "立即同步"],
  howApi: ["Full history, synced from your signed-in tab", "完整历史，从你已登录的标签页同步"],
  howDom: ["Saved as you open each chat on gemini.google.com", "在 gemini.google.com 打开对话时自动保存"],
  sourceSynced: ["Full history · last synced {when}", "完整历史 · 上次同步 {when}"],
  sourceFailed: ["Sync failed on {when}: {error}", "{when} 同步失败：{error}"],
  localTitle: ["Local sessions", "本机会话"],
  localUrl: ["address, e.g. http://127.0.0.1:8765", "地址，如 http://127.0.0.1:8765"],
  localToken: ["token", "令牌"],
  localConnect: ["Connect", "连接"],
  localHelp: [
    "Claude Code and Codex sessions, pulled every few minutes. On the machine that has them run: node dist/chattrove.mjs serve — it prints the address and the token. If that machine is remote, forward the port with ssh -L first.",
    "Claude Code 和 Codex 会话，每隔几分钟自动拉取。在保存这些会话的机器上运行：node dist/chattrove.mjs serve，它会打印地址和令牌。如果那台机器在远程，先用 ssh -L 转发端口。",
  ],
  localDone: ["Connected · {n} new or changed · {when}", "已连接 · {n} 条新增或更新 · {when}"],
  localShared: [" · {n} web chats shared", " · 已共享 {n} 条网页对话"],
  localShare: [
    "Also share my web chats with that program, so terminal search and AI tools (MCP) can read them. They are written to a file on the machine where it runs.",
    "同时把网页对话共享给该程序，让终端搜索和 AI 工具（MCP）也能读到。对话会写入该程序所在机器上的一个文件。",
  ],
  localOffline: ["Not reachable since {when} (is chattrove serve running?)", "{when} 起连不上（chattrove serve 在运行吗？）"],
  localError: ["Failed: {error}", "失败：{error}"],
  localOff: ["Not set up", "未设置"],
  howCli: ["Pulled from chattrove serve (below), or imported as a bundle", "从 chattrove serve 自动拉取（见下），或导入打包文件"],
  importHelp: [
    "Import accepts: a ChatTrove bundle (.ndjson or .ndjson.gz written by the pack command), an official ChatGPT or Claude conversations.json, or a raw Claude Code / Codex .jsonl session.",
    "可导入：ChatTrove 打包文件（pack 命令生成的 .ndjson 或 .ndjson.gz）、ChatGPT 或 Claude 官方导出的 conversations.json、Claude Code / Codex 的原始 .jsonl 会话文件。",
  ],
  opened: ["Opened {site} in a new tab; sync starts once the page has loaded.", "已在新标签页打开 {site}，页面加载后开始同步。"],
  syncing: ["{site}: syncing {done}/{total}…", "{site}：正在同步 {done}/{total}…"],
  listing: ["{site}: reading the conversation list…", "{site}：正在读取对话列表…"],
  synced: ["{site}: up to date, {saved} conversations saved.", "{site}：已是最新，本次保存 {saved} 个对话。"],
  syncError: ["{site}: sync failed ({error}). Make sure you are signed in on that tab.", "{site}：同步失败（{error}）。请确认该标签页已登录。"],
  imported: ["{name}: {n} conversations imported", "{name}：导入 {n} 个对话"],
  importSkipped: [", {n} skipped", "，跳过 {n} 条"],
  importUnknown: ["{name}: not a format ChatTrove recognises", "{name}：无法识别的文件格式"],
  importing: ["Reading {name}…", "正在读取 {name}…"],
  noResults: ["No conversation contains all of these words.", "没有对话同时包含这些词。"],
  count: ["{n} conversations", "{n} 个对话"],
  hits: ["{n} matching messages", "{n} 条消息命中"],
  you: ["You", "你"],
  openOriginal: ["Open original", "打开原对话"],
  copy: ["Copy", "复制"],
  copied: ["Copied", "已复制"],
  showAll: ["Show full message", "展开全文"],
  welcomeTitle: ["Nothing here yet", "这里还没有对话"],
  welcome1: ["Open “Sources” and press “Sync now” for ChatGPT and Claude.", "打开“数据来源”，分别对 ChatGPT 和 Claude 点“立即同步”。"],
  welcome2: ["Use Gemini as usual; each chat you open is saved.", "照常使用 Gemini，打开过的对话会自动保存。"],
  welcome3: ["For Claude Code and Codex, run the pack command on that machine and import the file.", "Claude Code 和 Codex：在那台机器上运行 pack 命令，再导入生成的文件。"],
  library: ["Library", "对话库"],
  popupHint: ["↵ open · Ctrl/⌘ ↵ read · Alt+1–5 continue in ChatGPT/Claude/Gemini/DeepSeek/Kimi", "↵ 打开 · Ctrl/⌘ ↵ 阅读 · Alt+1–5 在 ChatGPT/Claude/Gemini/DeepSeek/Kimi 接着聊"],
  popupSyncing: ["Syncing {what}", "同步中 {what}"],
  copiedCmd: ["Copied: {cmd}", "已复制：{cmd}"],
  popupEmptyTitle: ["Open each assistant once and ChatTrove fills up by itself", "把每个 AI 的网页打开一次，对话会自动同步进来"],
  popupEmptyHelp: ["Claude Code and Codex sessions are added from the Library page.", "Claude Code 和 Codex 的会话在“对话库”页面导入。"],
  byMeaning: ["About the same thing", "意思相近的对话"],
  popupSyncFailed: ["Sync failing: {what}. Open the Library for details.", "同步失败：{what}。打开“对话库”查看原因。"],
  semanticLoading: ["Getting the search-by-meaning model… {pct}%", "正在下载语义搜索模型… {pct}%"],
  semanticIndexing: ["Indexing by meaning {done}/{total}", "语义索引 {done}/{total}"],
  handoffEmpty: ["Open this chat once first; its text is not saved yet.", "这个对话的内容还没保存，请先打开一次。"],
  continueIn: ["Continue in", "接着聊："],
  semanticTitle: ["Search by meaning", "按意思搜索"],
  semanticHelp: [
    "Finds conversations about the same thing even when you do not remember the words. Runs in this browser; downloads a 118 MB model once from huggingface.co. Your conversations are not sent anywhere.",
    "记不清原话也能搜到意思相近的对话。在本机浏览器里运行；首次启用会从 huggingface.co 下载一次 118 MB 的模型。你的对话不会被发送到任何地方。",
  ],
  semanticOn: ["Turn on", "开启"],
  semanticOff: ["Turn off", "关闭"],
  semanticReady: ["On. {done} conversations indexed.", "已开启，已索引 {done} 个对话。"],
  semanticError: ["Could not start: {error}", "启动失败：{error}"],
  pick: ["Select a conversation to read it here.", "点击左侧的对话在这里阅读。"],
} as const;

export type Key = keyof typeof STRINGS;

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  let s: string = STRINGS[key][zh ? 1 : 0];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

export const locale = zh ? "zh-CN" : "en";
