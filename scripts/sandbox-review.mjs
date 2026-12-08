// A whole review, start to finish, in a sandbox: the built extension in a throwaway Chromium profile, with
// stand-ins for chatgpt.com and claude.ai that speak the endpoints the extension syncs from. Unlike the real
// sites, here the script may press send. The replies are real: each message sent is answered by a model
// through a command-line tool (by default Codex for the ChatGPT stand-in and Claude Code for the Claude one).
//
//   node build.mjs && node scripts/sandbox-review.mjs OUT_DIR
//
// What it exercises that the unit and e2e tests cannot: the request as the content script writes it into the
// box, sent as written; a model's own reply to it; that reply coming back through the site adapter and the
// sync loop; the board built from it; the instruction; the rewrite; a second round.
// REVIEWER_CHATGPT / REVIEWER_CLAUDE override the commands (the message is passed as the last argument).
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { findChrome } from "./demo-lib.mjs";

const out = resolve(process.argv[2] ?? "sandbox-out");
mkdirSync(out, { recursive: true });
const work = await mkdtemp(join(tmpdir(), "chattrove-sandbox-"));
const cwd = join(work, "cwd");
mkdirSync(cwd);

const COMMANDS = {
  chatgpt: (process.env.REVIEWER_CHATGPT ?? "codex exec --skip-git-repo-check").split(" "),
  claude: (process.env.REVIEWER_CLAUDE ?? 'claude -p --settings {"disableAllHooks":true}').split(" "),
};
const ask = (site, text) =>
  new Promise((done, fail) => {
    const [cmd, ...args] = COMMANDS[site];
    const child = spawn(cmd, [...args, text], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let reply = "";
    let err = "";
    child.stdout.on("data", (d) => (reply += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => child.kill(), 240_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      reply.trim() ? done(reply.trim()) : fail(new Error(`${cmd} gave no reply (exit ${code}): ${err.slice(-300)}`));
    });
  });

// ---- the two stand-in sites ----
const sites = { chatgpt: new Map(), claude: new Map() };
let serial = 0;
const iso = (ms) => new Date(ms).toISOString();
function send(site, text) {
  const id = `${site === "chatgpt" ? "sbx" : "00000000-0000-4000-8000-0000000000"}${String(++serial).padStart(2, "0")}`;
  const conv = { id, created: Date.now(), updated: Date.now(), messages: [{ role: "user", text, at: Date.now() }], error: null };
  sites[site].set(id, conv);
  ask(site, text).then(
    (reply) => {
      conv.messages.push({ role: "assistant", text: reply, at: Date.now() });
      conv.updated = Date.now();
    },
    (e) => (conv.error = String(e.message)),
  );
  return conv;
}
const page = (name) => `<!doctype html><meta charset="utf-8"><title>${name}</title>
<style>body{margin:0;font:15px/1.55 system-ui,sans-serif;background:#fff;color:#1c1b19;display:grid;grid-template-columns:230px 1fr;height:100vh}
aside{background:#f6f5f3;padding:18px;color:#57534e;border-right:1px solid #e6e2da}aside b{display:block;margin-bottom:12px}
main{display:flex;flex-direction:column;min-width:0}#log{flex:1;overflow:auto;padding:22px 40px}
.m{max-width:760px;margin:0 auto 14px;white-space:pre-wrap;padding:10px 14px;border-radius:12px}.m.user{background:#f1efea}.m.wait{color:#a29c92}
form{max-width:760px;width:100%;margin:0 auto 22px;display:flex;gap:10px;align-items:flex-end;padding:0 40px;box-sizing:border-box}
textarea{flex:1;height:150px;font:inherit;padding:12px 14px;border:1px solid #d6d2ca;border-radius:14px;resize:none}
button{font:600 14px system-ui;padding:10px 18px;border-radius:10px;border:0;background:#1c1b19;color:#fff}</style>
<aside><b>${name} (sandbox)</b>New chat</aside>
<main><div id="log"></div><form><textarea placeholder="Message ${name}"></textarea><button id="send" type="button">Send</button></form></main>
<script>
const log = document.getElementById("log"), box = document.querySelector("textarea");
const add = (cls, text) => { const d = document.createElement("div"); d.className = "m " + cls; d.textContent = text; log.append(d); log.scrollTop = log.scrollHeight; return d; };
document.getElementById("send").onclick = async () => {
  const text = box.value; if (!text.trim()) return;
  box.value = ""; add("user", text); const wait = add("wait", "…");
  const { id } = await (await fetch("/sandbox/send", { method: "POST", body: text })).json();
  for (;;) { await new Promise((r) => setTimeout(r, 1500)); const s = await (await fetch("/sandbox/state/" + id)).json();
    if (s.reply || s.error) { wait.className = "m"; wait.textContent = s.reply || ("error: " + s.error); document.body.dataset.answered = id; break; } }
};
</script>`;

function route(site, name) {
  return async (r) => {
    const req = r.request();
    const url = new URL(req.url());
    const json = (body) => r.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    const convs = sites[site];
    if (url.pathname === "/sandbox/send") return json({ id: send(site, req.postData() ?? "").id });
    const st = url.pathname.match(/^\/sandbox\/state\/(.+)$/);
    if (st) {
      const c = convs.get(st[1]);
      return json({ reply: c?.messages[1]?.text ?? null, error: c?.error ?? null });
    }
    if (site === "chatgpt") {
      if (url.pathname === "/api/auth/session") return json({ accessToken: "sandbox" });
      if (url.pathname === "/backend-api/gizmos/snorlax/sidebar") return json({ items: [], cursor: null });
      if (url.pathname === "/backend-api/conversations")
        return json({ items: url.searchParams.get("is_archived") === "true" ? [] : [...convs.values()].map((c) => ({ id: c.id, title: "Review", update_time: iso(c.updated) })) });
      const m = url.pathname.match(/^\/backend-api\/conversation\/(.+)$/);
      if (m) {
        const c = convs.get(m[1]);
        if (!c) return r.fulfill({ status: 404, body: "" });
        const mapping = {};
        c.messages.forEach((msg, i) => (mapping[`n${i}`] = { id: `n${i}`, parent: i ? `n${i - 1}` : null, message: { author: { role: msg.role }, create_time: msg.at / 1000, content: { content_type: "text", parts: [msg.text] } } }));
        return json({ id: c.id, title: "", create_time: c.created / 1000, update_time: c.updated / 1000, current_node: `n${c.messages.length - 1}`, mapping });
      }
    } else {
      if (url.pathname === "/api/organizations") return json([{ uuid: "org-sandbox", capabilities: ["chat"] }]);
      const base = "/api/organizations/org-sandbox/chat_conversations";
      if (url.pathname === base) return json([...convs.values()].map((c) => ({ uuid: c.id, name: "", updated_at: iso(c.updated) })));
      if (url.pathname.startsWith(base + "/")) {
        const c = convs.get(url.pathname.slice(base.length + 1));
        if (!c) return r.fulfill({ status: 404, body: "" });
        return json({
          uuid: c.id, name: "", created_at: iso(c.created), updated_at: iso(c.updated),
          chat_messages: c.messages.map((msg, i) => ({ uuid: `m${i}`, sender: msg.role === "user" ? "human" : "assistant", created_at: iso(msg.at), content: [{ type: "text", text: msg.text }] })),
        });
      }
    }
    if (/^\/(api|backend-api)\//.test(url.pathname)) return r.fulfill({ status: 404, body: "" });
    return r.fulfill({ contentType: "text/html", body: page(name) });
  };
}

const DRAFT = [
  "Hi, I'm Maya Chen, a second-year master's student in computer science at Lakeside University. I am very passionate about machine learning and have always been interested in technology since I was a child.",
  "During my internship at Northwind Labs last summer, I was responsible for working on the recommendation team. I helped with various tasks related to the ranking model and learned a lot of things. My work improved the click-through rate.",
  "I also built a open-source tool called PaperTrail that helps students manage citations. It has got 300 stars on GitHub and is used by many people around the world.",
  "I am a hard-working, detail-oriented team player who is good at communication. I am looking for a machine learning engineer position where I can utilize my skills and grow with the company. Thank you for your time and consideration.",
].join("\n\n");
const HOME = { chatgpt: "https://chatgpt.com/", claude: "https://claude.ai/new" };
const report = { steps: [] };
const note = (step, data) => {
  report.steps.push({ step, ...data });
  console.log(`✓ ${step}`, JSON.stringify(data));
};

const ext = resolve("dist/extension");
const context = await chromium.launchPersistentContext(join(work, "profile"), {
  executablePath: findChrome(),
  headless: false,
  args: ["--headless=new", "--no-sandbox", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    // A tab the extension opens by itself goes to the real address: here that leads nowhere, never to the real sites.
    "--host-resolver-rules=MAP chatgpt.com 127.0.0.1:9, MAP claude.ai 127.0.0.1:9, MAP gemini.google.com 127.0.0.1:9"],
  viewport: { width: 1280, height: 860 },
  locale: "en-US",
});
try {
  await context.route("https://chatgpt.com/**", route("chatgpt", "ChatGPT"));
  await context.route("https://claude.ai/**", route("claude", "Claude"));
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15000 }));
  const base = `chrome-extension://${new URL(worker.url()).host}`;
  const stored = (key) => worker.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
  const waitStored = async (key, has) => {
    for (let i = 0; i < 80; i++) {
      const v = await stored(key);
      if (v?.text?.includes(has)) return v.text;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`nothing under ${key} with ${has}`);
  };
  const closeStray = async () => {
    for (const p of context.pages()) if (p.url().startsWith("chrome-error://") || p.url() === "about:blank") await p.close();
  };
  const tabs = {};
  /** Opens the stand-in site, waits for the extension to write `has` into the box, checks it against what was left for it, presses send. */
  const sendFrom = async (site, has) => {
    const wanted = await waitStored(`handoff:${site}`, has);
    await closeStray();
    await tabs[site]?.close();
    const tab = (tabs[site] = await context.newPage());
    await tab.goto(HOME[site]);
    await tab.waitForFunction((x) => document.querySelector("textarea").value.includes(x), has, { timeout: 20000 });
    const inBox = await tab.inputValue("textarea");
    if (inBox !== wanted) throw new Error(`${site}: the box does not hold the request as written`);
    await tab.click("#send");
    return tab;
  };
  const answered = async (site) => {
    await tabs[site].waitForFunction(() => document.body.dataset.answered, null, { timeout: 250_000 });
    const c = [...sites[site].values()].pop();
    if (c.error) throw new Error(`${site}: ${c.error}`);
    return c.messages[1].text;
  };
  const boardStats = (p) =>
    p.evaluate(() => {
      const cards = [...document.querySelectorAll(".rv-card")];
      const section = (c) => { let e = c.previousElementSibling; while (e && e.tagName !== "H3") e = e.previousElementSibling; return e ? e.textContent : "pinned"; };
      const by = {};
      for (const c of cards) { const k = `${c.dataset.source}:${section(c)}`; by[k] = (by[k] ?? 0) + 1; }
      return {
        cards: cards.length, by,
        approx: document.querySelectorAll(".rv-fit").length,
        marks: document.querySelectorAll(".rv-draft > .rv-mark").length,
        agreedPassages: [...document.querySelectorAll(".rv-draft > .rv-mark.h2, .rv-draft > .rv-mark.h3")].map((m) => m.textContent),
        quotes: cards.map((c) => `${c.dataset.source}: ${c.querySelector(".rv-quote")?.textContent ?? "—"}`),
      };
    });

  const lib = await context.newPage();
  const errors = [];
  lib.on("pageerror", (e) => errors.push(String(e)));
  await lib.goto(`${base}/ui/search.html`);
  await lib.click("#reviewBtn");
  await lib.fill("#rvText", DRAFT);
  await lib.fill("#rvAsk", "This is my self-introduction for machine learning engineer interviews. Please review it.");
  await lib.click('.rv-target[data-source="gemini"]');
  await lib.click("#rvStart");
  await lib.waitForSelector(".rv-board");

  // ---- round one ----
  await Promise.all([sendFrom("chatgpt", "(ChatTrove · review "), sendFrom("claude", "(ChatTrove · review ")]);
  note("request written into both boxes as left for them, and sent", { chars: [...sites.chatgpt.values()][0].messages[0].text.length });
  const r1 = { chatgpt: await answered("chatgpt"), claude: await answered("claude") };
  writeFileSync(join(out, "round1-chatgpt.md"), r1.chatgpt);
  writeFileSync(join(out, "round1-claude.md"), r1.claude);
  note("both models answered", { chatgptChars: r1.chatgpt.length, claudeChars: r1.claude.length });

  await lib.bringToFront();
  await lib.click("#rvCheck");
  await lib.waitForFunction(() => document.querySelectorAll('.rv-chip[data-state="answered"]').length === 2, null, { timeout: 60000 });
  await lib.waitForTimeout(600);
  const b1 = await boardStats(lib);
  await lib.screenshot({ path: join(out, "board-round1.png") });
  note("replies came back through sync onto the board", { cards: b1.cards, by: b1.by, approximate: b1.approx, passagesWithTwoReviewers: b1.agreedPassages.length });

  // ---- cross-check: each model is sent the other's comments without names, and votes on them ----
  await lib.click("#rvCross");
  await Promise.all([sendFrom("chatgpt", "(ChatTrove · crosscheck "), sendFrom("claude", "(ChatTrove · crosscheck ")]);
  const asked = {};
  for (const site of ["chatgpt", "claude"]) {
    const request = [...sites[site].values()].pop().messages[0].text;
    writeFileSync(join(out, `crosscheck-request-${site}.md`), request);
    asked[site] = { comments: (request.match(/^\[c[a-z0-9]{5}\]/gm) ?? []).length, namesShown: /Claude|ChatGPT|Codex|GPT/.test(request) };
  }
  const x = { chatgpt: await answered("chatgpt"), claude: await answered("claude") };
  writeFileSync(join(out, "crosscheck-chatgpt.md"), x.chatgpt);
  writeFileSync(join(out, "crosscheck-claude.md"), x.claude);
  await lib.bringToFront();
  await lib.click("#rvCheck");
  await lib.waitForFunction(() => /2 of 2/.test(document.querySelector(".rv-cross-state")?.textContent ?? ""), null, { timeout: 60000 });
  await lib.waitForTimeout(600);
  const votes = await lib.evaluate(() => {
    const by = {};
    for (const v of document.querySelectorAll(".rv-vote")) { const k = `${v.dataset.source}:${v.classList[1]}`; by[k] = (by[k] ?? 0) + 1; }
    return { total: document.querySelectorAll(".rv-vote").length, by, backed: document.querySelector(".rv-bar .seg button:nth-child(2)")?.textContent, contested: [...document.querySelectorAll(".rv-bar .seg button")].find((b) => b.textContent.startsWith("Contested"))?.textContent };
  });
  await lib.screenshot({ path: join(out, "board-crosscheck.png") });
  await lib.locator(".rv-vote.disagree, .rv-vote.partly").first().scrollIntoViewIfNeeded().catch(() => {});
  await lib.waitForTimeout(300);
  await lib.screenshot({ path: join(out, "board-crosscheck-contested.png") });
  note("cross-check: verdicts came back onto the cards", { asked, ...votes });

  // ---- decisions ----
  if (await lib.locator("#rvAcceptAgreed").count()) await lib.click("#rvAcceptAgreed");
  await lib.waitForTimeout(300);
  const turnedDown = [];
  for (const words of ["Thank you for your time", "300 stars"]) {
    for (;;) {
      const card = lib.locator('.rv-card:not([data-decision="dismiss"])', { has: lib.locator(".rv-quote", { hasText: words }) }).first();
      if (!(await card.count())) break;
      turnedDown.push(await card.locator(".rv-quote").textContent());
      await card.locator(".rv-dismiss").click();
      await lib.waitForTimeout(150);
    }
  }
  const tally = await lib.textContent(".rv-tally");
  await lib.screenshot({ path: join(out, "board-decided.png") });
  note("decided", { tally, dismissedComments: turnedDown.length });

  // ---- one instruction, sent to the Claude stand-in; its rewrite comes back ----
  await lib.click('.rv-send[data-source="claude"]');
  await sendFrom("claude", "(ChatTrove · revise ");
  const instruction = [...sites.claude.values()].pop().messages[0].text;
  writeFileSync(join(out, "instruction.md"), instruction);
  const rewrite = await answered("claude");
  writeFileSync(join(out, "rewrite-claude.md"), rewrite);
  const tagged = /<revised>([\s\S]*?)<\/revised>/.exec(rewrite)?.[1].trim() ?? null;
  note("instruction sent, rewrite returned", { instructionChars: instruction.length, apply: (instruction.match(/^\d+\. /gm) ?? []).length, doNotApply: (instruction.split("## Do not apply")[1]?.match(/^- /gm) ?? []).length, rewriteInTags: !!tagged });

  await lib.bringToFront();
  await lib.click("#rvCheck");
  await lib.waitForTimeout(6000);
  await lib.click("#rvNext");
  await lib.waitForSelector("#rvText");
  await lib.waitForTimeout(500);
  const next = await lib.inputValue("#rvText");
  const hint = await lib.textContent(".rv-foot .help");
  await lib.screenshot({ path: join(out, "next-round.png") });
  note("next round filled in from the rewrite", { filledFromRewrite: tagged !== null && next === tagged, differsFromDraft: next !== DRAFT, hint });

  // ---- round two ----
  await lib.click("#rvStart");
  await lib.waitForSelector(".rv-board");
  await Promise.all([sendFrom("chatgpt", "(ChatTrove · review "), sendFrom("claude", "(ChatTrove · review ")]);
  const request2 = [...sites.chatgpt.values()].pop().messages[0].text;
  writeFileSync(join(out, "round2-request.md"), request2);
  const r2 = { chatgpt: await answered("chatgpt"), claude: await answered("claude") };
  writeFileSync(join(out, "round2-chatgpt.md"), r2.chatgpt);
  writeFileSync(join(out, "round2-claude.md"), r2.claude);
  await lib.bringToFront();
  await lib.click("#rvCheck");
  await lib.waitForFunction(() => document.querySelectorAll('.rv-chip[data-state="answered"]').length === 2, null, { timeout: 60000 });
  await lib.waitForTimeout(600);
  const b2 = await boardStats(lib);
  await lib.screenshot({ path: join(out, "board-round2.png") });
  const raisedAgain = b2.quotes.filter((q) => /Thank you for your time|300 stars/.test(q));
  note("round two", { settledPointsInRequest: (request2.split("Do not raise them again:")[1]?.split("<text>")[0].match(/^- /gm) ?? []).length, cards: b2.cards, by: b2.by, approximate: b2.approx, raisedAgain });

  await lib.goto(`${base}/ui/search.html#review`);
  await lib.reload();
  await lib.waitForSelector(".rv-row");
  await lib.evaluate(() => { const d = document.querySelector("#detail"); d.scrollTop = d.scrollHeight; });
  await lib.waitForTimeout(400);
  await lib.screenshot({ path: join(out, "home.png") });
  note("home lists both rounds", { rows: await lib.locator(".rv-row").count(), pageErrors: errors });
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
} finally {
  await context.close();
  await rm(work, { recursive: true, force: true });
}
