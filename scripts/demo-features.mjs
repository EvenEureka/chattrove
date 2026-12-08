// Records one short clip per feature for the README, from the built extension with made-up demo data:
//   node build.mjs && node scripts/demo-features.mjs OUT_DIR [name…]
//   for n in OUT_DIR/*/; do python3 scripts/demo-gif.py $n docs/assets/$(basename $n).gif; done
// The browser clips are the real extension at work. The two terminal clips are drawn, with the text of real
// runs (2026-12-06: `chattrove continue --in codex` started Codex 0.160; Claude Code called the MCP tools;
// 2026-12-07: Codex and Claude Code started with the briefing hook, and Claude Code without it),
// the working directory shortened to ~/code/api.
// The review clip is the real extension with made-up replies: see the note at that clip.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { handoffBrief } from "../src/core/handoff.ts";
import { chatPage, conv, extras, findChrome, fixture, SIDEBAR } from "./demo-lib.mjs";

const out = resolve(process.argv[2] ?? "demo-out");
const only = process.argv.slice(3);
const wanted = (name) => only.length === 0 || only.includes(name);

// A coding session and the one that carried it on in another tool.
const rl1 = conv("claude-code", "rl1", "Rate limiter for the API", [
  "Add a rate limiter to limiter.js: 100 requests per minute per API key, sliding window.",
  "A sliding-window log per key is the simplest correct choice here: keep the timestamps of the last minute and count them. I will write allow(key) in limiter.js that way.",
  "Keep it in memory, no Redis.",
  "In memory it is: a Map from key to an array of timestamps, pruned on every call. Next step is the pruning and a test for the 101st request.",
], 1, { project: "/work/api" });
const rl2 = conv("codex", "rl2", "↪ Rate limiter for the API", [
  handoffBrief(rl1, { tools: true }) + "write the pruning and the test for the 101st request",
  "Done. `allow(key)` now drops timestamps older than 60 s before counting, and `limiter.test.js` checks that request 101 inside one minute is refused.",
], 0, { project: "/work/api" });
const library = [...fixture, rl1, rl2];

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const icon = `data:image/png;base64,${readFileSync("src/extension/icons/icon48.png").toString("base64")}`;
const KBD = `kbd{position:absolute;left:24px;bottom:22px;font:600 15px system-ui;background:#1f1d1a;color:#fff;padding:7px 14px;border-radius:9px;box-shadow:0 6px 18px rgba(0,0,0,.25)}`;

/** A page screenshot inside a drawn browser window. */
const inWindow = (png, { label, addr = "any page", open = false, right = false }) => `<!doctype html><style>
  body{margin:0;width:1200px;height:750px;background:#e9e7e2;font:13px system-ui,sans-serif;overflow:hidden}
  .bar{height:44px;display:flex;align-items:center;gap:8px;padding:0 14px;background:#dedbd5;box-sizing:border-box}
  .dot{width:12px;height:12px;border-radius:50%}
  .addr{flex:1;margin:0 14px;height:28px;border-radius:14px;background:#f4f3ef;display:flex;align-items:center;padding:0 14px;color:#57534e}
  .ext{width:26px;height:26px;border-radius:7px;${open ? "box-shadow:0 0 0 3px #b4532a55;" : ""}}
  .bg{display:block;width:1200px;height:706px}
  ${KBD}
</style>
<div class="bar"><span class="dot" style="background:#ec6a5e"></span><span class="dot" style="background:#f4bf4f"></span><span class="dot" style="background:#61c554"></span>
  <div class="addr">${esc(addr)}</div><img class="ext" src="${icon}"></div>
<img class="bg" src="data:image/png;base64,${png.toString("base64")}">
${label ? `<kbd${right ? ' style="left:auto;right:24px"' : ""}>${esc(label)}</kbd>` : ""}`;

/** A drawn terminal or text file. `lines` are [class, text] pairs; classes: p prompt, d dim, a accent, g green, w white. */
const inTerminal = (title, lines, label, light = false) => `<!doctype html><style>
  body{margin:0;width:1200px;height:750px;background:#e9e7e2;overflow:hidden}
  .win{margin:26px 40px 0;height:650px;border-radius:12px;overflow:hidden;box-shadow:0 14px 40px rgba(0,0,0,.28);background:${light ? "#fbfaf7" : "#1b1a18"}}
  .bar{height:38px;display:flex;align-items:center;gap:8px;padding:0 14px;background:${light ? "#e7e4de" : "#2a2826"};color:${light ? "#57534e" : "#a8a29e"};font:13px system-ui,sans-serif}
  .dot{width:12px;height:12px;border-radius:50%}
  .bar span.t{flex:1;text-align:center;margin-right:60px}
  pre{margin:0;padding:18px 22px;font:16px/1.62 ui-monospace,"DejaVu Sans Mono",Menlo,monospace;color:${light ? "#292524" : "#d6d3d1"};white-space:pre-wrap;word-break:break-word}
  .p{color:#8fbf7f}.d{color:${light ? "#a8a29e" : "#8a8580"}}.a{color:${light ? "#b4532a" : "#e8a078"}}.g{color:#8fbf7f}.w{color:${light ? "#0c0a09" : "#fafaf9"};font-weight:600}
  .cur{display:inline-block;width:9px;height:17px;background:#d6d3d1;vertical-align:-3px}
  ${KBD}
</style>
<div class="win"><div class="bar"><span class="dot" style="background:#ec6a5e"></span><span class="dot" style="background:#f4bf4f"></span><span class="dot" style="background:#61c554"></span><span class="t">${esc(title)}</span></div>
<pre>${lines.map(([c, t]) => (c === "cur" ? `<span class="cur"></span>` : `<span class="${c}">${esc(t)}</span>`)).join("")}</pre></div>
${label ? `<kbd>${esc(label)}</kbd>` : ""}`;

const work = await mkdtemp(join(tmpdir(), "chattrove-demo-"));
const bundleOf = async (name, convs) => {
  const f = join(work, name);
  await writeFile(f, [JSON.stringify({ format: "chattrove-bundle", version: 1 }), ...convs.map((c) => JSON.stringify(c))].join("\n"));
  return f;
};
const ext = resolve("dist/extension");
const context = await chromium.launchPersistentContext(join(work, "profile"), {
  executablePath: findChrome(),
  headless: false,
  args: ["--headless=new", "--no-sandbox", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--force-device-scale-factor=2",
    "--host-resolver-rules=MAP chatgpt.com 127.0.0.1:9, MAP claude.ai 127.0.0.1:9, MAP gemini.google.com 127.0.0.1:9, MAP chat.deepseek.com 127.0.0.1:9, MAP www.kimi.com 127.0.0.1:9, MAP www.kimi.ai 127.0.0.1:9"],
  viewport: { width: 1200, height: 706 },
  deviceScaleFactor: 2,
  colorScheme: "light",
  locale: "en-US",
  acceptDownloads: true,
});
const server = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(chatPage("New chat", [], ["New chat", ...SIDEBAR], true));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15000 }));
  const base = `chrome-extension://${new URL(worker.url()).host}`;
  const stage = await context.newPage();
  await stage.setViewportSize({ width: 1200, height: 750 });

  /** Collects the frames of one clip and writes them where demo-gif.py looks. */
  const clip = (name) => {
    const dir = join(out, name, "frames");
    mkdirSync(dir, { recursive: true });
    const list = [];
    const add = async (html, ms) => {
      await stage.setContent(html);
      await stage.waitForTimeout(60);
      const file = `f${String(list.length).padStart(2, "0")}.png`;
      await stage.screenshot({ path: join(dir, file) });
      list.push({ file, ms });
    };
    return {
      page: async (p, ms, o) => add(inWindow(await p.screenshot(), o), ms),
      term: (title, lines, ms, label, light) => add(inTerminal(title, lines, label, light), ms),
      done: () => {
        writeFileSync(join(dir, "frames.json"), JSON.stringify(list));
        console.log(`${name}: ${list.length} frames`);
      },
    };
  };

  // ---- the library, filled with the demo conversations ----
  const lib = await context.newPage();
  await lib.goto(`${base}/ui/search.html`);
  await lib.setInputFiles("#file", await bundleOf("bundle.ndjson", library));
  await lib.waitForFunction((n) => document.querySelectorAll("#results li[data-source]").length === n, library.length);
  await lib.click("#manage");

  const site = await context.newPage();
  const siteUrl = `http://127.0.0.1:${server.address().port}/`;
  const openPanel = async () => {
    const opened = await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: "http://127.0.0.1/*" });
      return globalThis.chattroveOpenSearch(tab);
    });
    if (opened !== "ok") throw new Error(`the panel did not open over the page: ${opened}`);
    const panel = site.frames().find((f) => f.url().includes("/ui/popup.html"));
    await panel.waitForSelector("#results li[data-source]");
    await panel.waitForSelector("#preview .msg");
    await site.waitForTimeout(450);
    return panel;
  };
  const typeInto = async (panel, c, query, title, label) => {
    for (let i = 1; i <= query.length; i++) {
      await panel.fill("#q", query.slice(0, i));
      await site.waitForTimeout(170);
      if (i === query.length) {
        await panel.waitForFunction((t) => document.querySelector("#preview .p-title")?.textContent === t && document.querySelector("#preview .msg.hit mark"), title);
        await site.waitForTimeout(250);
      }
      if (i % 2 === 0 || i === query.length) await c.page(site, i === query.length ? 1700 : 130, { label, open: true });
    }
  };

  // ---- add an earlier conversation to the chat you are in ----
  if (wanted("insert")) {
    const c = clip("insert");
    await site.goto(siteUrl);
    await site.bringToFront();
    await site.click("textarea");
    await c.page(site, 1100, { label: "in a new chat · Alt + Shift + F", addr: "a chat with any assistant" });
    const panel = await openPanel();
    await c.page(site, 800, { label: "in a new chat · Alt + Shift + F", addr: "a chat with any assistant", open: true });
    await typeInto(panel, c, "stuck in eqw", "qsub job stuck in Eqw", "find the earlier conversation");
    await c.page(site, 1100, { label: "Shift + Enter ↵", open: true });
    await panel.press("#q", "Shift+Enter");
    await site.waitForFunction(() => document.querySelector("textarea").value.includes("(End of background.)"));
    await site.waitForSelector("#chattrove-overlay", { state: "detached" });
    await site.waitForTimeout(400);
    await c.page(site, 4200, { label: "its essentials are in your message box · you add your question and send", addr: "a chat with any assistant" });
    c.done();
  }

  // ---- hand a conversation on to another assistant ----
  if (wanted("handoff")) {
    const c = clip("handoff");
    await site.goto(siteUrl);
    await site.bringToFront();
    await c.page(site, 900, { label: "Alt + Shift + F" });
    const panel = await openPanel();
    await typeInto(panel, c, "kalman gain", "Position filter keeps drifting", "a conversation that stopped half-way in ChatGPT");
    await c.page(site, 1300, { label: "Alt + 2 · continue in Claude", open: true });
    await context.route("https://claude.ai/**", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, body: "" });
      return route.fulfill({ contentType: "text/html", body: chatPage("New chat", [], ["New chat", "Sensor fusion write-up", "Cover letter for the robotics internship", "Trip to Kyoto"], true) });
    });
    const [tab] = await Promise.all([context.waitForEvent("page"), panel.press("#q", "Alt+Digit2")]);
    await tab.waitForLoadState("domcontentloaded").catch(() => {});
    // A tab the extension opens goes to the real address, which is unreachable here; the same tab is sent
    // to the stand-in page while the note is still waiting, and the content script writes it in.
    const filled = () => tab.evaluate(() => (document.querySelector("textarea")?.value ?? "").includes("hand-off note")).catch(() => false);
    if (!(await filled())) await tab.goto("https://claude.ai/new");
    await tab.waitForFunction(() => (document.querySelector("textarea")?.value ?? "").includes("hand-off note"), null, { timeout: 20000 });
    await tab.setViewportSize({ width: 1200, height: 706 });
    await tab.waitForTimeout(500);
    await c.page(tab, 4500, { label: "a new chat in Claude, the hand-off note written in · you press send", addr: "a new chat in the other assistant" });
    await tab.close();
    await context.unroute("https://claude.ai/**");
    c.done();
  }

  // ---- the chain of hand-offs, in the Library ----
  if (wanted("chain")) {
    const c = clip("chain");
    await lib.bringToFront();
    await lib.reload();
    await lib.fill("#q", "rate limiter");
    await lib.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 2);
    await lib.waitForTimeout(300);
    await c.page(lib, 1300, { label: "two sessions, two tools, one piece of work", addr: "ChatTrove · Library" });
    await lib.click('#results li[data-source="codex"]');
    await lib.waitForSelector("#detail .chain .chain-link");
    await lib.waitForTimeout(400);
    await c.page(lib, 2600, { label: "the Codex session knows what it continues", addr: "ChatTrove · Library" });
    await lib.click("#detail .chain .chain-link");
    await lib.waitForFunction(() => document.querySelector("#detail .chain .chain-label")?.textContent === "Continued in");
    await lib.waitForTimeout(400);
    await c.page(lib, 3000, { label: "…and the Claude Code session links forward", addr: "ChatTrove · Library" });
    c.done();
  }

  // ---- Markdown export ----
  if (wanted("export")) {
    const c = clip("export");
    await lib.bringToFront();
    await lib.fill("#q", "kalman gain");
    await lib.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 4);
    await lib.click("#results li");
    await lib.waitForSelector("#detail .msg.hit");
    await lib.waitForTimeout(300);
    await c.page(lib, 1600, { label: "Save as Markdown", addr: "ChatTrove · Library" });
    const [one] = await Promise.all([lib.waitForEvent("download"), lib.click("#detail .d-meta >> text=Save as Markdown")]);
    const md = readFileSync(await one.path(), "utf8");
    await c.term(one.suggestedFilename(), [["", md.split("\n").slice(0, 24).join("\n") + "\n"], ["d", "…"]], 3200, "a plain Markdown note, ready for Obsidian or git", true);
    await lib.fill("#q", "");
    await lib.click("#manage");
    await lib.waitForSelector("#exportAll");
    await lib.locator("#exportAll").scrollIntoViewIfNeeded();
    await lib.waitForTimeout(300);
    await c.page(lib, 1500, { label: "Settings → Export all", addr: "ChatTrove · Library" });
    const [all] = await Promise.all([lib.waitForEvent("download"), lib.click("#exportAll")]);
    const zipPath = join(work, "all.zip");
    await all.saveAs(zipPath);
    const names = execFileSync("python3", ["-c", "import sys, zipfile; print('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))", zipPath], { encoding: "utf8" }).trim().split("\n");
    await lib.click("#manage");
    await c.term(all.suggestedFilename(), [["d", `$ unzip -l ${all.suggestedFilename()}\n`], ["", names.slice(0, 18).map((n) => "  " + n).join("\n") + "\n"], ["d", `  ${names.length} files, one folder per assistant`]], 3600, "…or the whole library as one zip", true);
    c.done();
  }

  // ---- an export from Chatrove (Gemini Vault) ----
  if (wanted("import")) {
    const c = clip("import");
    const t0 = Date.now() - 20 * 86_400_000;
    const archive = {
      export_metadata: { version: "1.0.0", account_email: "someone@example.com", total_conversations: 3 },
      conversations: [
        ["v1", "Async tutorial", "Explain async and await in Python.", "An async function returns a coroutine; await hands control back to the event loop until the result is ready."],
        ["v2", "Budget for the Lisbon trip", "Split a 1,400 euro budget over five days.", "Roughly 120 a day for food and transport, 500 for lodging, 300 held back."],
        ["v3", "Regex for log lines", "Match an ISO timestamp at the start of a line.", "Use ^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2} and anchor it with the multiline flag."],
      ].map(([id, title, q, a], i) => ({ id, title, created_time: t0 + i * 3_600_000, updated_time: t0 + i * 3_600_000 + 60_000,
        messages: [{ role: "user", content: q, timestamp: t0 + i * 3_600_000 }, { role: "assistant", content: a, timestamp: t0 + i * 3_600_000 + 60_000 }] })),
    };
    const file = join(work, "gemini_vault_archive_20261201.json");
    await writeFile(file, JSON.stringify(archive, null, 2));
    await lib.bringToFront();
    await lib.fill("#q", "");
    await lib.click("#manage");
    await lib.waitForSelector("#file", { state: "attached" });
    await lib.waitForTimeout(300);
    await c.page(lib, 1500, { label: "Settings → Import · gemini_vault_archive_20261201.json", addr: "ChatTrove · Library" });
    await lib.setInputFiles("#file", file);
    await lib.waitForFunction(() => /3 conversations imported/.test(document.querySelector("#status")?.textContent ?? ""));
    await lib.evaluate(() => document.querySelector("#status").scrollIntoView({ block: "center" }));
    await lib.waitForTimeout(300);
    await c.page(lib, 2200, { label: "a Chatrove / Gemini Vault export is taken as it is", addr: "ChatTrove · Library", right: true });
    await lib.click("#manage");
    await lib.fill("#q", "event loop");
    await lib.waitForFunction(() => document.querySelector("#results li .r-title, #results li")?.textContent.includes("Async tutorial"));
    await lib.click("#results li");
    await lib.waitForSelector("#detail .msg.hit");
    await lib.waitForTimeout(300);
    await c.page(lib, 3000, { label: "…and searchable next to everything else", addr: "ChatTrove · Library" });
    c.done();
  }

  // ---- the overview and the looks (last: it adds more history) ----
  if (wanted("looks")) {
    const c = clip("looks");
    await lib.bringToFront();
    await lib.fill("#q", "");
    await lib.click("#manage");
    await lib.setInputFiles("#file", await bundleOf("more.ndjson", extras));
    await lib.waitForFunction((n) => (document.querySelector("#status")?.textContent ?? "").includes(String(n)), extras.length);
    await lib.reload();
    await lib.waitForSelector("#detail .overview .topics button");
    await lib.waitForTimeout(1200);
    await c.page(lib, 2600, { label: "your history at a glance", addr: "ChatTrove · Library" });
    await lib.click("#manage");
    await lib.evaluate(() => document.querySelector("#lookAccent").scrollIntoView({ block: "center" }));
    await lib.waitForTimeout(300);
    await c.page(lib, 1500, { label: "Settings → Look", addr: "ChatTrove · Library", right: true });
    const look = async (pick, label, ms = 1500) => {
      await pick();
      await lib.waitForTimeout(350);
      await lib.click("#manage");
      await lib.waitForSelector("#detail .overview .topics button");
      await lib.waitForTimeout(500);
      await c.page(lib, ms, { label, addr: "ChatTrove · Library" });
      await lib.click("#manage");
      await lib.waitForTimeout(200);
    };
    await look(() => lib.locator("#lookMode button").nth(2).click(), "dark");
    await look(() => lib.click('#lookAccent [data-accent="ocean"]'), "dark · ocean");
    await look(() => lib.click('#lookAccent [data-accent="forest"]'), "dark · forest");
    await look(() => lib.locator("#lookMode button").nth(1).click(), "light · forest");
    await look(() => lib.click('#lookAccent [data-accent="violet"]'), "light · violet", 2400);
    c.done();
  }

  // ---- chattrove continue, in a terminal ----
  if (wanted("continue")) {
    const c = clip("continue");
    const title = "~/code/api";
    const cmd = "chattrove continue --last --in codex";
    const P = ["p", "~/code/api $ "];
    for (const n of [0, 9, 18, 25, 30, cmd.length]) await c.term(title, [P, ["w", cmd.slice(0, n)], ["cur"]], n === cmd.length ? 900 : 160, "yesterday: Claude Code · today: Codex");
    const head = [P, ["w", cmd + "\n"], ["d", "Continuing “Add a rate limiter to limiter.js: 100 requests per minute per API key, sliding w…”\n(Claude Code) in Codex, in ~/code/api\n\n"]];
    const note = [
      ["a", "› "], ["", "I am picking up a conversation I had earlier with Claude Code (title: Add a rate limiter to\n  limiter.js: 100 requests per minute per API key, sliding w…, 2026-12-05). This is the hand-off note.\n"],
      ["d", "  (ChatTrove · continues claude-code:demo0001-aaaa-bbbb-cccc-000000000001)\n  It was work in: ~/code/api\n\n  ## The whole conversation\n  Me: Add a rate limiter to limiter.js: 100 requests per minute per API key, sliding window.\n  Claude Code: A sliding-window log per key is the simplest correct choice here: …\n  Me: Keep it in memory, no Redis.\n  Claude Code: In memory it is: a Map from key to an array of timestamps, pruned on every call. …\n  …\n"],
      ["", "  Before going on, restate in two or three sentences what has been settled and what is still open.\n\n"],
    ];
    await c.term(title, [...head, ...note, ["d", "  Working…"]], 2600, "Codex starts with the hand-off note as its first message");
    await c.term(title, [...head, ...note,
      ["g", "• "], ["w", "We settled on an in-memory sliding-window rate limiter in limiter.js: allow(key) will enforce\n  100 requests per minute per API key using a Map of timestamp arrays, with no Redis. Still open are\n  implementing timestamp pruning and testing that the 101st request is rejected; the hand-off doesn’t\n  confirm any code was completed.\n"]],
      5200, "…and picks up where Claude Code stopped");
    c.done();
  }

  // ---- the briefing a coding agent starts with ----
  if (wanted("brief")) {
    const c = clip("brief");
    const title = "~/code/ratelimit-api";
    const P = ["p", "~/code/ratelimit-api $ "];
    const Q = "Without reading any file or running any command: what do you already know about\n  earlier work in this directory by other tools, and what is left to do?\n\n";
    // Before: a new session knows nothing of what the other tool did here yesterday.
    const before = [P, ["w", "claude\n"], ["a", "> "], ["", Q], ["g", "● "], ["w", "I know nothing.\n\n"]];
    await c.term(title, [P, ["w", "claude"], ["cur"]], 900, "yesterday Claude Code worked here · today, a new session");
    await c.term(title, before, 2600, "a new session starts from zero");
    const cmd = "chattrove hooks install";
    for (const n of [0, 9, 15, cmd.length]) await c.term(title, [...before, P, ["w", cmd.slice(0, n)], ["cur"]], n === cmd.length ? 700 : 170, "one command, once");
    const install = [P, ["w", cmd + "\n"], ["d", "Claude Code: start hook written to ~/.claude/settings.json\nCodex: start hook written to ~/.codex/hooks.json\n  Codex runs a new hook only after you review it: open Codex and type /hooks once.\n\n"]];
    await c.term(title, [...before, ...install], 2200, "one command, once");
    const codex = [P, ["w", "codex\n"], ["d", "hook: SessionStart Completed\n"], ["a", "› "], ["", Q.replace("earlier work in this directory by other tools", "where the work in this directory stands")]];
    await c.term(title, [...install, ...codex, ["d", "  Working…"]], 1800, "now open the other tool: Codex");
    await c.term(title, [...install, ...codex,
      ["g", "• "], ["w", "Earlier session notes say limiter.js implements an in-memory limit of 100 requests per\n  minute per API key, rejecting the 101st request.\n"],
      ["g", "• "], ["w", "Those notes say old timestamps are never removed; a TODO remains, and no test was added.\n"],
      ["g", "• "], ["w", "No dependencies were added, and Redis was excluded. I haven’t verified these notes\n  against the current files.\n"]],
      6000, "Codex already knows what Claude Code did here");
    const claude = [P, ["w", "claude\n"], ["a", "> "], ["", Q]];
    await c.term(title, [...claude,
      ["g", "● "], ["w", "From a session briefing (not verified against the files): on 2026-12-07 a Claude Code\n  session added allow(key) to limiter.js, an in-memory Map-based limiter that allows 100\n  requests per minute per API key and refuses the 101st. A later Codex session only restated this.\n"],
      ["g", "● "], ["w", "Constraints set then: keep it in memory (no Redis) and add no dependencies; none were added.\n"],
      ["g", "● "], ["w", "Left to do: drop timestamps older than a minute (there is a TODO in limiter.js) and add a test.\n"]],
      6500, "…and the same in Claude Code · nothing pasted, built from files on your machine");
    c.done();
  }

  // ---- an agent looking things up through the MCP server ----
  if (wanted("mcp")) {
    const c = clip("mcp");
    const title = "a coding agent with the chattrove MCP server";
    const ask = [["a", "> "], ["w", "Before we go on with limiter.js: what did I settle on for the rate limiter in my earlier\n  sessions? Look it up with the chattrove tools.\n\n"]];
    const calls = [
      [["g", "● "], ["", "chattrove · search_conversations"], ["d", '(query: "rate limiter")\n  └ 3 of 3 conversations match.\n\n']],
      [["g", "● "], ["", "chattrove · get_conversation"], ["d", '(id: "codex:01a24eaf-27a7-71c2-b735-c2cabc858f34")\n  └ ↪ Add a rate limiter to limiter.js… · Codex · 2026-12-07\n\n']],
      [["g", "● "], ["", "chattrove · get_conversation"], ["d", '(id: "claude-code:demo0001-aaaa-bbbb-cccc-000000000001")\n  └ Add a rate limiter to limiter.js… · Claude Code · 2026-12-05\n\n']],
    ];
    await c.term(title, [...ask, ["cur"]], 1800, "ask about work done in another tool");
    for (let i = 1; i <= calls.length; i++) await c.term(title, [...ask, ...calls.slice(0, i).flat()], 1000, "the agent searches your conversations itself · read-only");
    await c.term(title, [...ask, ...calls.flat(),
      ["g", "● "], ["w", "You settled on an in-memory sliding-window log limiter in limiter.js with no Redis: allow(key)\n  permits 100 requests per minute per API key, backed by a Map from key to an array of timestamps\n  pruned on every call. Nothing was implemented yet — as of the last session allow was still a stub\n  returning true, so the pruning logic and the test that the 101st request is rejected remain open.\n"]],
      5600, "tried in Claude Code and Codex · any MCP client can do this");
    c.done();
  }

  // ---- one text, reviewed by several assistants ----
  // The draft is made up. The Claude and ChatGPT comments are shortened from real reviews of it (2026-12-07,
  // Claude Code and Codex answering the request ChatTrove writes); the Gemini comments are written by hand.
  if (wanted("review")) {
    const c = clip("review");
    const draft = [
      "Hi, I'm Maya Chen, a second-year master's student in computer science at Lakeside University. I am very passionate about machine learning and have always been interested in technology since I was a child.",
      "During my internship at Northwind Labs last summer, I was responsible for working on the recommendation team. I helped with various tasks related to the ranking model and learned a lot of things. My work improved the click-through rate.",
      "I also built a open-source tool called PaperTrail that helps students manage citations. It has got 300 stars on GitHub and is used by many people around the world.",
      "I am a hard-working, detail-oriented team player who is good at communication. I am looking for a machine learning engineer position where I can utilize my skills and grow with the company. Thank you for your time and consideration.",
    ].join("\n\n");
    const reviews = {
      claude: [
        '1. "I am very passionate about machine learning and have always been interested in technology since I was a child." Nearly every candidate says this, and it gives the interviewer nothing to ask about. Say what you work on. Suggested rewrite: "My focus is recommendation and ranking models."',
        '2. "I was responsible for working on the recommendation team." This says where you sat, not what you did. Name your own piece of the work.',
        '3. "I helped with various tasks related to the ranking model and learned a lot of things." The weakest sentence: "helped with", "various tasks" and "a lot of things" are placeholders. Give one concrete task and the technique you used.',
        '4. "My work improved the click-through rate." Your strongest claim, with no number and no method. Suggested rewrite: "In the A/B test, my change raised click-through rate by [N]%."',
        '5. "a open-source" Grammar: this should be "an open-source".',
        '6. "Thank you for your time and consideration." A cover-letter closing; spoken aloud it sounds stiff. End on the previous sentence.',
        "",
        "General",
        "",
        "7. General claims stand where specifics should be. You have two real assets, the click-through result and a 300-star project; give each a concrete action and a number.",
      ].join("\n"),
      chatgpt: [
        '1. "I am very passionate about machine learning" This is broad, and it uses introduction time without showing what interests you. Replace it with a specific motivation.',
        '2. "I helped with various tasks related to the ranking model" Specify your contribution so interviewers can assess your experience. Suggested rewrite: “I [implemented/evaluated] [specific change] to the ranking model.”',
        '3. "My work improved the click-through rate." A useful outcome that needs evidence. If you have the figure, give it: “which raised click-through rate by X% in an online test.”',
        '4. "It has got 300 stars on GitHub and is used by many people around the world." “Has got” is wordy and “many people around the world” is vague. Suggested rewrite: “It has earned 300 stars on GitHub.”',
        '5. "I am a hard-working, detail-oriented team player who is good at communication." These qualities persuade more when shown through an example than when listed.',
        '6. "Thank you for your time and consideration." This sounds like a cover letter; leave it out of a spoken introduction.',
        "",
        "General",
        "",
        "7. The order (education, internship, project, goal) is easy to follow. Prefer concrete detail over more content.",
      ].join("\n"),
      gemini: [
        '1. "My work improved the click-through rate." Quantify it. Even a range such as "by about 2%" makes this the line they remember.',
        '2. "I am a hard-working, detail-oriented team player" Three stock adjectives in a row. Keep one and attach it to something you did.',
        '3. "utilize my skills and grow with the company" Generic. Name the kind of problem you want to work on, for example ranking or retrieval.',
        '4. "second-year master\'s student in computer science at Lakeside University" Add your graduation date: interviewers will ask when you can start.',
        "",
        "General",
        "",
        "5. About 45 seconds when spoken, which is the right length.",
      ].join("\n"),
    };
    const homes = { chatgpt: "https://chatgpt.com/", claude: "https://claude.ai/new", gemini: "https://gemini.google.com/app" };
    const names = { chatgpt: "ChatGPT", claude: "Claude", gemini: "Gemini" };
    for (const host of ["chatgpt.com", "claude.ai", "gemini.google.com"])
      await context.route(`https://${host}/**`, (route) => {
        const url = new URL(route.request().url());
        if (/^\/(api|backend-api|_\/)/.test(url.pathname)) return route.fulfill({ status: 503, body: "" });
        return route.fulfill({ contentType: "text/html", body: chatPage("New chat", [], ["New chat", "Cover letter for the robotics internship", "Sensor fusion write-up", "Trip to Kyoto"], true) });
      });
    const stored = (key) => worker.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
    const closeSites = async () => {
      for (const p of context.pages()) if (/^https:\/\/(chatgpt\.com|claude\.ai|gemini\.google\.com)\//.test(p.url()) || p.url().startsWith("chrome-error://")) await p.close();
    };
    /** The tab the extension opened goes to an unreachable address here; a tab is sent to the stand-in page while the text still waits. */
    const boxOf = async (source, has) => {
      const tab = await context.newPage();
      await tab.goto(homes[source]);
      await tab.bringToFront();
      await tab.waitForFunction((x) => (document.querySelector("textarea")?.value ?? "").includes(x), has, { timeout: 20000 });
      await tab.setViewportSize({ width: 1200, height: 706 });
      await tab.evaluate(() => {
        const ta = document.querySelector("textarea");
        ta.style.height = "330px";
        ta.scrollTop = 0;
      });
      await tab.waitForTimeout(400);
      return tab;
    };

    await lib.bringToFront();
    if (await lib.isVisible("#panel")) await lib.click("#manage");
    await lib.click("#reviewBtn");
    await lib.waitForSelector("#rvText");
    await c.page(lib, 1300, { label: "Review: one text, several assistants", addr: "ChatTrove · Library" });
    await lib.fill("#rvText", draft);
    await lib.fill("#rvAsk", "This is my self-introduction for machine learning engineer interviews.");
    await lib.evaluate(() => (document.querySelector("#rvText").scrollTop = 0));
    await c.page(lib, 2000, { label: "paste the text once", addr: "ChatTrove · Library" });
    await lib.click("#rvStart");
    await lib.waitForSelector(".rv-board .rv-notice");
    const prompt = (await stored("handoff:claude")).text;
    await closeSites();
    for (const source of ["chatgpt", "claude", "gemini"]) {
      const tab = await boxOf(source, "(ChatTrove · review ");
      await c.page(tab, source === "chatgpt" ? 2400 : 1300, { label: `the same request is in ${names[source]}'s message box · you press send`, addr: `a new chat in ${names[source]}` });
      await tab.close();
    }
    await lib.bringToFront();
    await c.page(lib, 1500, { label: "back in ChatTrove: waiting for the three replies", addr: "ChatTrove · Library" });
    await lib.setInputFiles("#file", await bundleOf("reviews.ndjson", Object.entries(reviews).map(([source, reply]) => conv(source, `rv-${source}`, "Review my self-introduction", [prompt, reply], 0, { url: homes[source] }))));
    await lib.waitForFunction(() => document.querySelectorAll(".rv-card").length >= 19);
    await lib.waitForTimeout(500);
    await c.page(lib, 3600, { label: "every comment sits on the words it is about · darker = more reviewers agree", addr: "ChatTrove · Library" });
    await lib.locator(".rv-draft > .rv-mark.h3").first().click();
    await lib.waitForTimeout(900);
    await c.page(lib, 2600, { label: "click a passage: all three flagged this sentence", addr: "ChatTrove · Library" });
    await lib.click("#rvAcceptAgreed");
    await lib.waitForSelector('.rv-card[data-decision="accept"]');
    await lib.waitForTimeout(300);
    await c.page(lib, 2000, { label: "accept what two or more reviewers back, in one click", addr: "ChatTrove · Library" });
    for (const text of ["Thank you for your time", "Thank you for your time"]) {
      await lib.locator('.rv-card:not([data-decision="dismiss"])', { hasText: text }).first().locator(".rv-dismiss").click();
      await lib.waitForTimeout(200);
    }
    await lib.locator(".rv-card", { hasText: "an open-source" }).locator(".rv-accept").click();
    await lib.waitForTimeout(200);
    await lib.locator(".rv-card", { hasText: "graduation date" }).locator(".rv-dismiss").click();
    await lib.waitForTimeout(200);
    await lib.locator('.rv-card[data-decision="dismiss"]').first().scrollIntoViewIfNeeded();
    await lib.waitForTimeout(300);
    await c.page(lib, 2400, { label: "dismiss what you disagree with", addr: "ChatTrove · Library" });
    await lib.click('.rv-send[data-source="claude"]');
    for (let i = 0; i < 50 && !(await stored("handoff:claude"))?.text?.includes("revise"); i++) await lib.waitForTimeout(100);
    await closeSites();
    const tab = await boxOf("claude", "(ChatTrove · revise ");
    await c.page(tab, 4200, { label: "one instruction for Claude: apply these, leave those · no pasting of three replies", addr: "a new chat in Claude" });
    await tab.close();
    await lib.bringToFront();
    await lib.click("#rvNext");
    await lib.waitForSelector("#rvText");
    await lib.waitForTimeout(500);
    await c.page(lib, 3200, { label: "next round: reviewers are told what you already turned down", addr: "ChatTrove · Library" });
    await lib.goto(`${base}/ui/search.html#review`);
    await lib.reload();
    await lib.waitForSelector(".rv-score");
    await lib.evaluate(() => { const d = document.querySelector("#detail"); d.scrollTop = d.scrollHeight; });
    await lib.waitForTimeout(400);
    await c.page(lib, 3600, { label: "and a tally of whose comments you actually take", addr: "ChatTrove · Library" });
    c.done();

    // ---- cross-check, on the same review. The verdicts are written by hand. ----
    const x = clip("crosscheck");
    await lib.click(".rv-row");
    await lib.waitForSelector("#rvCross");
    await lib.locator(".rv-bar .seg button", { hasText: "All" }).click();
    await lib.evaluate(() => (document.querySelector(".rv-cards").scrollTop = 0));
    await lib.waitForTimeout(500);
    await x.page(lib, 2200, { label: "three reviews are in · do the reviewers agree with each other?", addr: "ChatTrove · Library" });
    await lib.click("#rvCross");
    for (let i = 0; i < 50 && !(await stored("handoff:gemini"))?.text?.includes("crosscheck"); i++) await lib.waitForTimeout(100);
    const asked = { chatgpt: (await stored("handoff:chatgpt")).text, claude: (await stored("handoff:claude")).text, gemini: (await stored("handoff:gemini")).text };
    await x.page(lib, 1600, { label: "Cross-check", addr: "ChatTrove · Library" });
    await closeSites();
    const xtab = await boxOf("chatgpt", "(ChatTrove · crosscheck ");
    await x.page(xtab, 4200, { label: "ChatGPT gets the others' comments as Reviewer A and B · no names · you press send", addr: "a new chat in ChatGPT" });
    await xtab.close();
    await closeSites();
    await worker.evaluate(() => chrome.storage.local.remove(["handoff:claude", "handoff:gemini", "handoff:chatgpt"]));
    const line = (source, has, verdict) => `[${new RegExp(`\\[(c[a-z0-9]{5})\\][^\\n]*${has}`).exec(asked[source])[1]}] ${verdict}`;
    const verdicts = {
      chatgpt: [
        line("chatgpt", "Nearly every candidate says this", "agree — it tells the interviewer nothing they can follow up on."),
        line("chatgpt", "where you sat", "agree — the sentence names a team, not a contribution."),
        line("chatgpt", "A cover-letter closing", "agree — it is written language, not spoken."),
        line("chatgpt", "graduation date", "disagree — that is on the résumé; a spoken introduction should stay short."),
        line("chatgpt", "Three stock adjectives", "agree — one trait with an example is stronger."),
        line("chatgpt", "Generic. Name the kind of problem", "agree — it would fit any company."),
      ],
      claude: [
        line("claude", "Has got", "partly — “has got” is fine when spoken; only “many people around the world” should go."),
        line("claude", "shown through an example", "agree — listed qualities are discounted."),
        line("claude", "graduation date", "disagree — it interrupts the opening; they will ask if they need it."),
        line("claude", "Quantify it", "agree — the number is what gets remembered."),
        line("claude", "Generic. Name the kind of problem", "agree — the goal sentence is where to be specific."),
      ],
      gemini: [
        line("gemini", "Grammar: this should be", "agree — a plain error."),
        line("gemini", "Has got", "agree — tighten it and keep the number."),
        line("gemini", "where you sat", "agree — say what you built."),
        line("gemini", "A cover-letter closing", "partly — shorten it to a plain “thanks” instead of cutting it."),
      ],
    };
    await lib.bringToFront();
    await lib.setInputFiles("#file", await bundleOf("verdicts.ndjson", Object.entries(verdicts).map(([source, lines]) => conv(source, `rx-${source}`, "Cross-check", [asked[source], lines.join("\n")], 0, { url: homes[source] }))));
    await lib.waitForFunction(() => document.querySelectorAll(".rv-vote").length >= 15);
    await lib.locator(".rv-card", { hasText: "graduation date" }).scrollIntoViewIfNeeded();
    await lib.evaluate(() => (document.querySelector(".rv-cards").scrollTop = 0));
    await lib.waitForTimeout(500);
    await x.page(lib, 4200, { label: "their verdicts land on each comment: who agrees, who objects and why", addr: "ChatTrove · Library" });
    await lib.locator(".rv-bar .seg button", { hasText: "Contested" }).click();
    await lib.waitForTimeout(500);
    await x.page(lib, 4200, { label: "Contested: only the comments another reviewer pushed back on", addr: "ChatTrove · Library" });
    await lib.locator(".rv-bar .seg button", { hasText: "Backed" }).click();
    await lib.waitForTimeout(500);
    await x.page(lib, 3200, { label: "Backed by 2+: flagged by two reviewers, or endorsed in the cross-check", addr: "ChatTrove · Library" });
    x.done();
  }
} finally {
  server.close();
  await context.close();
}
