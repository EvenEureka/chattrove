import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { pack } from "../src/cli/pack.ts";
import { importText } from "../src/core/importer.ts";

const jsonl = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";

test("pack turns session directories into a bundle the importer reads back", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chattrove-"));
  try {
    const claude = join(dir, "claude", "-work-app");
    const codex = join(dir, "codex", "2026", "05", "02");
    await mkdir(claude, { recursive: true });
    await mkdir(codex, { recursive: true });
    await writeFile(
      join(claude, "s-1.jsonl"),
      jsonl([
        { type: "user", sessionId: "s-1", timestamp: "2026-03-01T10:00:00Z", message: { role: "user", content: "why is it slow" } },
        { type: "assistant", sessionId: "s-1", timestamp: "2026-03-01T10:00:02Z", message: { role: "assistant", content: [{ type: "text", text: "N+1 queries." }] } },
      ]),
    );
    await writeFile(join(claude, "empty.jsonl"), jsonl([{ type: "mode" }]));
    await writeFile(
      join(codex, "rollout-a.jsonl"),
      jsonl([
        { type: "session_meta", payload: { id: "th-1" } },
        { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "review this" }] } },
        { type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Looks fine." }] } },
      ]),
    );
    await writeFile(
      join(codex, "rollout-b.jsonl"),
      jsonl([
        { type: "session_meta", payload: { id: "th-2", parent_thread_id: "th-1" } },
        { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "sub task" }] } },
      ]),
    );

    await writeFile(
      join(codex, "rollout-c.jsonl"),
      jsonl([
        { type: "session_meta", payload: { id: "th-3", originator: "codex_exec", source: "exec" } },
        { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "You are an independent reviewer." }] } },
        { type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Reject." }] } },
      ]),
    );

    const out = join(dir, "bundle.ndjson.gz");
    const summary = await pack({ out, claudeDir: join(dir, "claude"), codexDir: join(dir, "codex") });
    assert.deepEqual(summary, { claudeCode: 1, codex: 1, skippedSubagents: 1, skippedAutomated: 1, messages: 4, parsed: 5 });

    const result = importText("bundle.ndjson", gunzipSync(await readFile(out)).toString("utf8"));
    assert.equal(result.kind, "bundle");
    assert.deepEqual(result.conversations.map((c) => c.id).sort(), ["claude-code:s-1", "codex:th-1"]);

    const withSubs = await pack({ out, claudeDir: undefined, codexDir: join(dir, "codex"), includeSubagents: true });
    assert.equal(withSubs.codex, 2);
    const everything = await pack({ out, claudeDir: undefined, codexDir: join(dir, "codex"), includeSubagents: true, includeAutomated: true });
    assert.equal(everything.codex, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
