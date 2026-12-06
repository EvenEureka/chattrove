// End-to-end check of the built extension in a real Chromium:
// load it, import a bundle, search, open a result. Run with `npm run e2e`.
// Needs Chromium: set CHROME_PATH, or have Playwright's Chromium installed.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const root = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(root)) {
    for (const d of readdirSync(root).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
      const p = join(root, d, "chrome-linux64", "chrome");
      if (existsSync(p)) return p;
    }
  }
  throw new Error("Chromium not found; set CHROME_PATH");
}

const DAY = 86_400_000;
const now = Date.now();
const conv = (source, id, title, texts, ageDays, extra = {}) => ({
  id: `${source}:${id}`, source, nativeId: id, title,
  createdAt: now - ageDays * DAY, updatedAt: now - ageDays * DAY,
  messages: texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text })), ...extra,
});
const fixture = [
  conv("chatgpt", "c1", "Kalman filter intuition", ["Explain the Kalman gain without matrices.", "Think of it as a trust dial between your prediction and the new measurement. When the sensor is noisy the gain is small."], 3, { url: "https://chatgpt.com/c/c1" }),
  conv("claude", "u1", "论文摘要修改", ["帮我改一下摘要，主线是多径时延估计。", "先用两句话说清主线：问题是什么，你的方法比已有方法好在哪里。"], 12, { url: "https://claude.ai/chat/u1" }),
  conv("gemini", "g1", "Weekend in Chicago", ["Plan a two-day trip to Chicago in winter.", "Day one: the Art Institute in the morning, then deep-dish pizza."], 40, { url: "https://gemini.google.com/app/g1" }),
  conv("claude-code", "s1", "qsub 作业排查", ["qsub 提交后作业一直是 Eqw 状态，怎么回事？", "集群需要 AFS 凭证。先执行 kinit 再执行 aklog，然后重新提交。"], 1, { project: "/work/cluster-jobs" }),
  conv("codex", "t1", "Review the retry logic", ["Review the retry logic in client.py.", "The backoff never resets after a success, so one outage slows every later request."], 7, { project: "/work/api-client" }),
];

const ext = resolve("dist/extension");
const work = await mkdtemp(join(tmpdir(), "chattrove-e2e-"));
const bundle = join(work, "bundle.ndjson");
await writeFile(bundle, [JSON.stringify({ format: "chattrove-bundle", version: 1 }), ...fixture.map((c) => JSON.stringify(c))].join("\n"));

const context = await chromium.launchPersistentContext(join(work, "profile"), {
  executablePath: findChrome(),
  headless: false,
  args: ["--headless=new", "--no-sandbox", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  viewport: { width: 1280, height: 800 },
  colorScheme: process.env.SCHEME === "dark" ? "dark" : "light",
});
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15000 }));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`chrome-extension://${id}/ui/search.html`);

  // Empty store: the welcome text and the sources panel are shown.
  await page.waitForSelector("#results .empty h2");
  assert.equal(await page.isVisible("#panel"), true);

  await page.setInputFiles("#file", bundle);
  await page.waitForSelector("#results li[data-source]");
  assert.equal(await page.locator("#results li[data-source]").count(), 5);
  assert.match(await page.textContent("#status"), /5/);

  // One word said inside a coding session finds it among five assistants.
  await page.fill("#q", "aklog");
  await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 1);
  assert.equal(await page.textContent("#results li .r-title"), "qsub 作业排查");
  assert.equal(await page.textContent("#results li mark"), "aklog");

  await page.click("#results li");
  assert.equal(await page.textContent("#detail .d-title"), "qsub 作业排查");
  assert.equal(await page.textContent("#detail .cmd code"), "claude --resume s1");
  assert.equal(await page.textContent("#detail .msg.hit mark"), "aklog");

  // Chinese substring, and a web conversation links back to its origin.
  await page.fill("#q", "时延估计");
  await page.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "论文摘要修改");
  await page.click("#results li");
  assert.equal(await page.getAttribute("#detail .d-meta a", "href"), "https://claude.ai/chat/u1");

  // Turning a source off removes its conversations from the list.
  await page.fill("#q", "");
  await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 5);
  await page.click('#chips .chip[data-source="codex"]');
  await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 4);
  await page.click('#chips .chip[data-source="codex"]');

  // Data survives a reload (it lives in IndexedDB, not in the page).
  await page.reload();
  await page.waitForSelector("#results li[data-source]");
  assert.equal(await page.locator("#results li[data-source]").count(), 5);

  if (process.env.SHOT) {
    await page.fill("#q", "kalman gain");
    await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 1);
    await page.click("#results li");
    await page.screenshot({ path: process.env.SHOT });
    await page.fill("#q", "");
    await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 5);
    await page.click("#manage");
    await page.screenshot({ path: process.env.SHOT.replace(/\.png$/, "-all.png") });
  }
  assert.deepEqual(errors, []);
  console.log("e2e ok");
} finally {
  await context.close();
  await rm(work, { recursive: true, force: true });
}
