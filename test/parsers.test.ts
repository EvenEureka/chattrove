import assert from "node:assert/strict";
import { test } from "node:test";
import { parseChatGPT } from "../src/core/parsers/chatgpt.ts";
import { parseClaudeCode } from "../src/core/parsers/claudeCode.ts";
import { parseClaudeWeb } from "../src/core/parsers/claudeWeb.ts";
import { parseCodex } from "../src/core/parsers/codex.ts";
import { parseGemini } from "../src/core/parsers/gemini.ts";

const jsonl = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n");

test("Claude Code: keeps what was typed and answered, drops tools, thinking and injected text", () => {
  const conv = parseClaudeCode(
    jsonl([
      {
        type: "user",
        sessionId: "s-1",
        cwd: "/work/app",
        timestamp: "2026-03-01T10:00:00.000Z",
        message: {
          role: "user",
          content: [
            { type: "text", text: "<ide_opened_file>The user opened foo.py</ide_opened_file>" },
            { type: "text", text: "为什么 dataloader 会卡住？" },
          ],
        },
      },
      {
        type: "assistant",
        sessionId: "s-1",
        timestamp: "2026-03-01T10:00:05.000Z",
        message: {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "secret" },
            { type: "text", text: "先看 num_workers。" },
            { type: "tool_use", id: "t1", name: "Bash", input: { command: "nproc" } },
          ],
        },
      },
      {
        type: "user",
        sessionId: "s-1",
        timestamp: "2026-03-01T10:00:06.000Z",
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "1" }] },
      },
      {
        type: "assistant",
        sessionId: "s-1",
        timestamp: "2026-03-01T10:00:09.000Z",
        message: { role: "assistant", content: [{ type: "text", text: "登录节点只有 1 个核。" }] },
      },
      { type: "user", sessionId: "s-1", isSidechain: true, message: { role: "user", content: "subagent prompt" } },
      { type: "ai-title", sessionId: "s-1", aiTitle: "Dataloader 卡住排查" },
    ]),
  );

  assert.ok(conv);
  assert.equal(conv.id, "claude-code:s-1");
  assert.equal(conv.title, "Dataloader 卡住排查");
  assert.equal(conv.project, "/work/app");
  assert.deepEqual(
    conv.messages.map((m) => [m.role, m.text]),
    [
      ["user", "为什么 dataloader 会卡住？"],
      ["assistant", "先看 num_workers。\n\n登录节点只有 1 个核。"],
    ],
  );
  assert.equal(conv.createdAt, Date.parse("2026-03-01T10:00:00.000Z"));
  assert.equal(conv.updatedAt, Date.parse("2026-03-01T10:00:09.000Z"));
});

test("Claude Code: a session with no title is named after the first thing the user said", () => {
  const conv = parseClaudeCode(
    jsonl([{ type: "user", sessionId: "s-2", message: { role: "user", content: "fix the flaky test\nplease" } }]),
  );
  assert.equal(conv?.title, "fix the flaky test");
});

test("Claude Code: a file with no conversation in it yields nothing", () => {
  assert.equal(parseClaudeCode(jsonl([{ type: "mode", mode: "default" }]) + "\n{broken"), null);
});

test("Codex: reads user and assistant messages, ignores harness text and duplicated events", () => {
  const conv = parseCodex(
    jsonl([
      { timestamp: "2026-05-02T08:00:00.000Z", type: "session_meta", payload: { id: "th-1", cwd: "/repo", timestamp: "2026-05-02T08:00:00.000Z" } },
      { timestamp: "2026-05-02T08:00:01.000Z", type: "response_item", payload: { type: "message", role: "developer", content: [{ type: "input_text", text: "be nice" }] } },
      {
        timestamp: "2026-05-02T08:00:01.000Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context>\ncwd: /repo\n</environment_context>" }] },
      },
      { timestamp: "2026-05-02T08:00:02.000Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "review the retry logic" }] } },
      { timestamp: "2026-05-02T08:00:03.000Z", type: "response_item", payload: { type: "reasoning", encrypted_content: "xxx" } },
      { timestamp: "2026-05-02T08:00:04.000Z", type: "event_msg", payload: { type: "agent_message", message: "The backoff never resets." } },
      { timestamp: "2026-05-02T08:00:04.000Z", type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "The backoff never resets." }] } },
      { timestamp: "2026-05-02T08:00:05.000Z", type: "response_item", payload: { type: "function_call_output", output: "retry retry retry" } },
    ]),
  );

  assert.ok(conv);
  assert.equal(conv.id, "codex:th-1");
  assert.equal(conv.title, "review the retry logic");
  assert.equal(conv.project, "/repo");
  assert.equal(conv.subagent, undefined);
  assert.deepEqual(
    conv.messages.map((m) => [m.role, m.text]),
    [
      ["user", "review the retry logic"],
      ["assistant", "The backoff never resets."],
    ],
  );
});

test("Codex: a session spawned by another agent is marked as a subagent", () => {
  const conv = parseCodex(
    jsonl([
      { type: "session_meta", payload: { id: "th-2", parent_thread_id: "th-1" } },
      { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "check novelty" }] } },
    ]),
  );
  assert.equal(conv?.subagent, true);
});

test("ChatGPT: follows the branch the user last saw and skips hidden and non-text nodes", () => {
  const conv = parseChatGPT({
    conversation_id: "c-1",
    title: "Kalman filter intuition",
    create_time: 1760000000,
    update_time: 1760000600.5,
    current_node: "n5",
    mapping: {
      root: { id: "root", parent: null, message: null },
      n1: { id: "n1", parent: "root", message: { author: { role: "system" }, content: { content_type: "text", parts: ["sys"] } } },
      n2: { id: "n2", parent: "n1", message: { author: { role: "user" }, create_time: 1760000001, content: { content_type: "text", parts: ["explain the Kalman gain"] } } },
      n3: { id: "n3", parent: "n2", message: { author: { role: "assistant" }, content: { content_type: "text", parts: ["abandoned first draft"] } } },
      n4: { id: "n4", parent: "n2", message: { author: { role: "assistant" }, content: { content_type: "thoughts", thoughts: [] } } },
      n5: { id: "n5", parent: "n4", message: { author: { role: "assistant" }, content: { content_type: "multimodal_text", parts: [{ asset_pointer: "x" }, "It weighs the measurement against the prediction."] } } },
      n6: { id: "n6", parent: "n2", message: { author: { role: "user" }, metadata: { is_visually_hidden_from_conversation: true }, content: { content_type: "text", parts: ["hidden"] } } },
    },
  });

  assert.ok(conv);
  assert.equal(conv.id, "chatgpt:c-1");
  assert.equal(conv.url, "https://chatgpt.com/c/c-1");
  assert.equal(conv.title, "Kalman filter intuition");
  assert.equal(conv.createdAt, 1760000000000);
  assert.equal(conv.updatedAt, 1760000600500);
  assert.deepEqual(
    conv.messages.map((m) => [m.role, m.text]),
    [
      ["user", "explain the Kalman gain"],
      ["assistant", "It weighs the measurement against the prediction."],
    ],
  );
});

test("Claude web: reads export-style conversations", () => {
  const conv = parseClaudeWeb({
    uuid: "u-1",
    name: "",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:10:00Z",
    chat_messages: [
      { uuid: "m1", sender: "human", text: "帮我改一下摘要", created_at: "2026-04-01T00:00:00Z" },
      { uuid: "m2", sender: "assistant", text: "fallback", content: [{ type: "text", text: "可以，先说主线。" }, { type: "tool_use", name: "x" }] },
    ],
  });

  assert.ok(conv);
  assert.equal(conv.id, "claude:u-1");
  assert.equal(conv.url, "https://claude.ai/chat/u-1");
  assert.equal(conv.title, "帮我改一下摘要");
  assert.deepEqual(
    conv.messages.map((m) => [m.role, m.text]),
    [
      ["user", "帮我改一下摘要"],
      ["assistant", "可以，先说主线。"],
    ],
  );
});

test("Claude web: with a current leaf, edited-away branches are left out", () => {
  const conv = parseClaudeWeb({
    uuid: "u-2",
    name: "Branches",
    current_leaf_message_uuid: "m4",
    chat_messages: [
      { uuid: "m1", sender: "human", text: "first wording", parent_message_uuid: "root" },
      { uuid: "m2", sender: "assistant", text: "answer to first", parent_message_uuid: "m1" },
      { uuid: "m3", sender: "human", text: "edited wording", parent_message_uuid: "root" },
      { uuid: "m4", sender: "assistant", text: "answer to edited", parent_message_uuid: "m3" },
    ],
  });
  assert.deepEqual(conv?.messages.map((m) => m.text), ["edited wording", "answer to edited"]);
});

test("Gemini: turns arrive newest first and are read back in the order they were said", () => {
  const turn = (user: string, answer: string, seconds: number) => [["c_x", "r_x"], null, [[user, null, null]], [[["rc_x", [answer], [null, []]]]], [seconds, 0]];
  const conv = parseGemini("abc123", [turn("and Payless?", "Payless is cheaper.", 1790000200), turn("Is Avis good?", "Avis is reliable.", 1790000100)], "Avis与Payless对比");
  assert.ok(conv);
  assert.equal(conv.id, "gemini:abc123");
  assert.equal(conv.url, "https://gemini.google.com/app/abc123");
  assert.equal(conv.title, "Avis与Payless对比");
  assert.equal(conv.createdAt, 1790000100000);
  assert.equal(conv.updatedAt, 1790000200000);
  assert.deepEqual(
    conv.messages.map((m) => [m.role, m.text]),
    [
      ["user", "Is Avis good?"],
      ["assistant", "Avis is reliable."],
      ["user", "and Payless?"],
      ["assistant", "Payless is cheaper."],
    ],
  );
  assert.equal(parseGemini("empty", []), null);
});

test("DeepSeek: keeps what was typed and answered on the current branch, drops reasoning and tips", async () => {
  const { parseDeepSeek } = await import("../src/core/parsers/deepseek.ts");
  const msg = (id: number, parent: number | null, role: string, fragments: { type: string; content: string }[]) => ({ message_id: id, parent_id: parent, role, inserted_at: 1790000000 + id, fragments });
  const conv = parseDeepSeek({
    chat_session: { id: "abc-1", title: "梯度裁剪", updated_at: 1790000100.5, inserted_at: 1790000000.25, current_message_id: 5 },
    chat_messages: [
      msg(1, null, "USER", [{ type: "REQUEST", content: "梯度裁剪是做什么的？" }]),
      msg(2, 1, "ASSISTANT", [{ type: "THINK", content: "the user asks about clipping" }, { type: "RESPONSE", content: "它限制梯度的范数。" }, { type: "TIP", content: "内容由 AI 生成" }]),
      msg(3, 2, "USER", [{ type: "REQUEST", content: "first wording, later edited" }]),
      msg(4, 2, "USER", [{ type: "REQUEST", content: "阈值怎么选？" }]),
      msg(5, 4, "ASSISTANT", [{ type: "RESPONSE", content: "从 1.0 开始试。" }]),
    ],
  });
  assert.ok(conv);
  assert.equal(conv.id, "deepseek:abc-1");
  assert.equal(conv.url, "https://chat.deepseek.com/a/chat/s/abc-1");
  assert.equal(conv.title, "梯度裁剪");
  assert.equal(conv.updatedAt, 1790000100500);
  assert.deepEqual(conv.messages.map((m) => [m.role, m.text]), [
    ["user", "梯度裁剪是做什么的？"],
    ["assistant", "它限制梯度的范数。"],
    ["user", "阈值怎么选？"],
    ["assistant", "从 1.0 开始试。"],
  ]);
  assert.equal(parseDeepSeek({ chat_session: { id: "x" }, chat_messages: [] }), null);
});

test("Kimi: messages arrive newest first; text blocks are kept, reasoning and stages dropped", async () => {
  const { parseKimi } = await import("../src/core/parsers/kimi.ts");
  const conv = parseKimi(
    {
      chat: { id: "c-1", name: "卡尔曼滤波", createTime: "2026-12-06T10:00:00.000000Z", updateTime: "2026-12-06T10:05:00.000000Z" },
      messages: [
        { id: "m4", parentId: "m3", role: "assistant", createTime: "2026-12-06T10:05:00Z", blocks: [{ multiStage: {} }, { think: { content: "hidden" } }, { text: { content: "增益决定信多少传感器。" } }] },
        { id: "m3", parentId: "m2", role: "user", blocks: [{ text: { content: "增益是什么？" } }] },
        { id: "m2", parentId: "m1", role: "assistant", blocks: [{ think: { content: "hidden" } }, { text: { content: "先预测再修正。" } }] },
        { id: "m1", parentId: "m0", role: "user", blocks: [{ text: { content: "什么是卡尔曼滤波" } }] },
        { id: "m0", parentId: "", role: "system", blocks: [] },
      ],
    },
    "https://www.kimi.ai",
  );
  assert.ok(conv);
  assert.equal(conv.url, "https://www.kimi.ai/chat/c-1");
  assert.equal(conv.updatedAt, Date.parse("2026-12-06T10:05:00Z"));
  assert.deepEqual(conv.messages.map((m) => [m.role, m.text]), [
    ["user", "什么是卡尔曼滤波"],
    ["assistant", "先预测再修正。"],
    ["user", "增益是什么？"],
    ["assistant", "增益决定信多少传感器。"],
  ]);
});
