// Produces the README pictures from the built extension with made-up demo data:
//   node build.mjs && node scripts/demo-shots.mjs OUT_DIR
// then scripts/demo-gif.py turns the frames into docs/assets/demo.gif.
// MODEL_CACHE=<dir> serves the embedding model from a local copy (for the search-by-meaning picture).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const out = resolve(process.argv[2] ?? "demo-out");
mkdirSync(join(out, "frames"), { recursive: true });

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const root = join(homedir(), ".cache", "ms-playwright");
  for (const d of readdirSync(root).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
    const p = join(root, d, "chrome-linux64", "chrome");
    if (existsSync(p)) return p;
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

const kalman = [
  "My position filter keeps drifting after a few minutes. Where should I start looking?",
  "Start with the two noise settings. If the process noise is set too low, the filter trusts its own prediction too much and ignores what the sensor says.",
  "The sensor is a cheap GPS, about 3 m of error.",
  "Then tell the filter that: set the measurement noise from that 3 m figure and leave the process noise as the thing you tune.",
  "What does the Kalman gain actually do with those two numbers?",
  "Think of the Kalman gain as a trust dial between your prediction and the new measurement. Noisy sensor, small gain: the estimate barely moves. Confident sensor, large gain: the estimate jumps to the reading.",
  "So if my estimate lags behind the truth, the gain is too small?",
  "Yes. Raise the process noise a little and watch the gain grow until the lag is gone.",
];

const fixture = [
  conv("chatgpt", "demo-kalman", "Position filter keeps drifting", kalman, 23, { url: "https://chatgpt.com/c/demo-kalman", project: "Robotics" }),
  conv("claude", "u1", "Sensor fusion write-up", ["Tighten this paragraph about how the Kalman gain blends the IMU with GPS.", "Here is a shorter version: the Kalman gain decides, at every step, how far the estimate moves toward the new reading."], 9, { url: "https://claude.ai/chat/u1" }),
  conv("deepseek", "d1", "卡尔曼滤波推导", ["帮我推导一下 Kalman gain 的公式，从最小化后验协方差出发。", "设后验协方差为 P，对增益 K 求导并令其为零，可得 K = P H^T (H P H^T + R)^-1。"], 41, { url: "https://chat.deepseek.com/a/chat/s/d1" }),
  conv("claude-code", "s1", "Fix the EKF update step", ["The Kalman gain in ekf.py comes out as NaN after the first update.", "The innovation covariance is singular because R is all zeros. Give R the sensor variance and the gain is finite again."], 2, { project: "/work/drone-nav" }),
  conv("gemini", "g1", "Weekend in Chicago", ["Plan a two-day trip to Chicago in winter.", "Day one: the Art Institute in the morning, then deep-dish pizza."], 40, { url: "https://gemini.google.com/app/g1" }),
  conv("kimi", "k1", "读论文：多径时延估计", ["这篇论文的主要贡献是什么？", "它把时延估计写成稀疏恢复问题，在低信噪比下比传统相关法更稳。"], 15, { url: "https://www.kimi.com/chat/k1" }),
  conv("codex", "t1", "Review the retry logic", ["Review the retry logic in client.py.", "The backoff never resets after a success, so one outage slows every later request."], 7, { project: "/work/api-client" }),
  conv("chatgpt", "c2", "Sourdough starter schedule", ["My starter smells like nail polish remover.", "It is hungry. Feed it twice a day for three days and keep it a little warmer."], 60, { url: "https://chatgpt.com/c/c2" }),
  conv("claude", "u2", "Cover letter for the robotics internship", ["Make the opening less generic.", "Open with the drone you built, not with the sentence about being passionate."], 30, { url: "https://claude.ai/chat/u2" }),
  conv("claude-code", "s2", "qsub job stuck in Eqw", ["Why does qsub leave my job in Eqw?", "The cluster needs an AFS token. Run kinit, then aklog, and submit again."], 5, { project: "/work/cluster-jobs" }),
  conv("deepseek", "d2", "周报怎么写", ["帮我把这周的工作写成三条。", "一、完成滤波器调参；二、修复 EKF 更新步骤；三、整理实验记录。"], 3, { url: "https://chat.deepseek.com/a/chat/s/d2" }),
  conv("gemini", "g2", "Explain attention to a 10-year-old", ["Explain attention in transformers simply.", "Each word looks around the sentence and decides which other words matter for understanding it."], 18, { url: "https://gemini.google.com/app/g2" }),
];

// More made-up history, added only for the overview picture so it has something to show.
const EXTRA = [
  ["chatgpt", "Retry logic for the upload client"], ["claude", "Paper outline: delay estimation"], ["gemini", "Dinner ideas for six"], ["deepseek", "论文摘要润色"],
  ["claude-code", "Retry tests are flaky"], ["chatgpt", "Paper figures: colour scheme"], ["kimi", "论文相关工作怎么写"], ["codex", "Refactor the upload client"],
  ["claude", "Delay estimation with sparse recovery"], ["chatgpt", "Kalman smoother or filter?"], ["gemini", "Chicago museums in winter"], ["deepseek", "滤波器调参记录"],
  ["claude-code", "Upload client times out"], ["claude", "Internship cover letter, second pass"], ["chatgpt", "Sourdough hydration maths"], ["kimi", "滤波器论文精读"],
];
const extras = [];
for (let i = 0; i < 46; i++) {
  const [source, title] = EXTRA[i % EXTRA.length];
  const age = 8 + ((i * 37) % 170) + (i % 3 === 0 ? 0 : (i * 5) % 9);
  extras.push(conv(source, `x${i}`, i < EXTRA.length ? title : `${title} (${Math.floor(i / EXTRA.length) + 1})`, ["Notes on this, please.", "Here is a short summary with the main points in order."], age,
    source === "claude-code" || source === "codex" ? { project: "/work/upload-client" } : { url: `https://example.invalid/${i}` }));
}

// A plain chat page, not any real product's interface.
const chatPage = (title, messages, sidebar) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>
  body{margin:0;font:15px/1.6 system-ui,sans-serif;color:#1f2328;background:#fff;display:flex;height:100vh}
  aside{width:230px;background:#f6f6f4;border-right:1px solid #e7e5e0;padding:18px 12px;box-sizing:border-box;flex:none}
  aside b{display:block;margin:0 8px 14px;font-size:14px;color:#57534e}
  aside div{padding:7px 8px;border-radius:8px;font-size:13.5px;color:#44403c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  aside div.on{background:#e7e5e0}
  main{flex:1;overflow-y:auto}
  .col{max-width:720px;margin:0 auto;padding:26px 24px 200px}
  .u{margin:22px 0 22px auto;max-width:78%;width:fit-content;background:#f1efea;padding:10px 16px;border-radius:18px}
  .a{margin:22px 0}
  .box{position:sticky;bottom:18px;margin:0 auto;max-width:720px;border:1px solid #d6d3d1;border-radius:22px;padding:13px 18px;color:#a8a29e;background:#fff}
</style>
<aside><b>Chats</b>${sidebar.map((s, i) => `<div class="${i === 0 ? "on" : ""}">${s}</div>`).join("")}</aside>
<main><div class="col">${messages.map((m, i) => `<div class="${i % 2 ? "a" : "u"}"><p>${m}</p></div>`).join("")}</div><div class="box">Message…</div></main>`;
const SIDEBAR = ["Position filter keeps drifting", "Sourdough starter schedule", "Birthday gift ideas", "Regex for dates", "Tax form question", "Python packaging", "Trip to Kyoto"];
const OTHER = ["What should I read after Dune?", "If you liked the politics, try The Left Hand of Darkness. If you liked the scale, try Hyperion."];

const ext = resolve("dist/extension");
const work = await mkdtemp(join(tmpdir(), "chattrove-demo-"));
const bundle = join(work, "bundle.ndjson");
await writeFile(bundle, [JSON.stringify({ format: "chattrove-bundle", version: 1 }), ...fixture.map((c) => JSON.stringify(c))].join("\n"));

const context = await chromium.launchPersistentContext(join(work, "profile"), {
  executablePath: findChrome(),
  headless: false,
  args: ["--headless=new", "--no-sandbox", `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--force-device-scale-factor=2",
    "--host-resolver-rules=MAP chatgpt.com 127.0.0.1:9, MAP claude.ai 127.0.0.1:9, MAP gemini.google.com 127.0.0.1:9, MAP chat.deepseek.com 127.0.0.1:9, MAP www.kimi.com 127.0.0.1:9, MAP www.kimi.ai 127.0.0.1:9"],
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 2,
  colorScheme: process.env.SCHEME === "dark" ? "dark" : "light",
  locale: "en-US",
});
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15000 }));
  const id = new URL(worker.url()).host;
  const base = `chrome-extension://${id}`;

  // ---- library ----
  const page = await context.newPage();
  await page.goto(`${base}/ui/search.html`);
  await page.setInputFiles("#file", bundle);
  await page.waitForFunction((n) => document.querySelectorAll("#results li[data-source]").length === n, fixture.length);
  await page.click("#manage");
  await page.fill("#q", "kalman gain");
  await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 4);
  await page.click("#results li");
  await page.waitForSelector("#detail .msg.hit");
  await page.screenshot({ path: join(out, "library.png") });

  // ---- search by meaning ----
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 780, height: 560 });
  if (process.env.MODEL_CACHE) {
    const cache = process.env.MODEL_CACHE;
    await context.route("https://huggingface.co/**", async (route) => {
      const m = new URL(route.request().url()).pathname.match(/^\/(Xenova\/[^/]+)\/resolve\/[^/]+\/(.+)$/);
      const file = m && join(cache, m[1], m[2]);
      if (file && existsSync(file)) return route.fulfill({ path: file, headers: { "access-control-allow-origin": "*" } });
      return route.continue();
    });
    await page.click("#manage");
    await page.click("#semanticBtn");
    await page.waitForFunction(() => /indexed/.test(document.querySelector("#semanticState")?.textContent ?? ""), null, { timeout: 240000 });
    await popup.goto(`${base}/ui/popup.html`);
    // None of these words occur in the conversation they should find.
    for (const q of ["why does my location estimate wander off over time", "my tracking slowly goes wrong", "bread dough smells strange", "how much should I believe a noisy sensor"]) {
      await popup.fill("#q", q);
      const found = await popup.waitForSelector("#results .divider", { timeout: 30000 }).then(() => true, () => false);
      console.log(`meaning: "${q}" → ${found ? await popup.evaluate(() => [...document.querySelectorAll("#results .divider ~ li .r-title")].map((e) => e.textContent).join(" | ")) : "nothing"}`);
      if (!found) continue;
      await popup.waitForFunction(() => document.querySelector("#preview .p-title")?.textContent === document.querySelector('#results li[aria-selected="true"] .r-title')?.textContent);
      await popup.waitForTimeout(300);
      await popup.screenshot({ path: join(out, "meaning.png") });
      break;
    }
    // Off again, so the typing frames below show word matches only.
    await page.click("#semanticBtn");
    await page.waitForTimeout(500);
  }

  // ---- the hero sequence: shortcut, type, pick, land on the sentence ----
  // The panel opens over a stand-in page served from this machine (the extension may script 127.0.0.1 without being asked).
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(chatPage("Chat", OTHER, ["What to read after Dune", ...SIDEBAR]));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const frames = [];
  let n = 0;
  const bg = await context.newPage();
  await bg.setViewportSize({ width: 1200, height: 706 });
  await bg.goto(`http://127.0.0.1:${server.address().port}/`);
  const shot = async (ms, label) => {
    const name = `p${String(n++).padStart(2, "0")}.png`;
    await bg.screenshot({ path: join(out, "frames", name) });
    frames.push({ bg: name, ms, label, open: n > 1 });
  };
  await shot(1000, "Alt + Shift + F");
  const opened = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "http://127.0.0.1/*" });
    return globalThis.chattroveOpenSearch(tab);
  });
  if (opened !== "ok") throw new Error(`the panel did not open over the page: ${opened}`);
  const panel = bg.frames().find((f) => f.url().includes("/ui/popup.html"));
  await panel.waitForSelector("#results li[data-source]");
  await panel.waitForSelector("#preview .msg");
  await bg.waitForTimeout(500);
  await shot(1100, "Alt + Shift + F");
  const query = "kalman gain";
  for (let i = 1; i <= query.length; i++) {
    await panel.fill("#q", query.slice(0, i));
    await bg.waitForTimeout(170);
    if (i === query.length) {
      await panel.waitForFunction(() => document.querySelector("#preview .p-title")?.textContent === "Position filter keeps drifting" && document.querySelector("#preview .msg.hit mark"));
      await bg.waitForTimeout(200);
    }
    await shot(i === query.length ? 2200 : 95, "type what you remember");
  }
  await bg.screenshot({ path: join(out, "overlay.png") });
  frames[frames.length - 1].label = "the match, in context";
  frames.push({ ...frames[frames.length - 1], ms: 900, label: "Enter ↵" });

  // The original conversation, on a stand-in for the chat site (a tab the extension opens itself would go to the real one).
  await context.route("https://chatgpt.com/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/backend-api/")) return route.fulfill({ status: 503, body: "" });
    return route.fulfill({ contentType: "text/html", body: chatPage("Position filter keeps drifting", kalman, SIDEBAR) });
  });
  const original = await context.newPage();
  await original.setViewportSize({ width: 1200, height: 706 });
  await original.goto("https://chatgpt.com/c/demo-kalman");
  await original.waitForSelector("main p");
  await original.evaluate(() => document.querySelector("main").scrollTo(0, 1e6));
  await bg.bringToFront();
  await panel.press("#q", "Enter").catch(() => {});
  await original.waitForSelector(".chattrove-hit", { timeout: 15000 });
  await original.waitForTimeout(2600);
  await original.screenshot({ path: join(out, "frames", "bg-after.png") });
  await original.screenshot({ path: join(out, "jump.png") });
  frames.push({ bg: "bg-after.png", ms: 3200, label: "…and you are at the sentence", open: false, after: true });
  server.close();

  // ---- the overview, with a fuller library ----
  const more = join(work, "more.ndjson");
  await writeFile(more, [JSON.stringify({ format: "chattrove-bundle", version: 1 }), ...extras.map((c) => JSON.stringify(c))].join("\n"));
  await page.bringToFront();
  await page.setInputFiles("#file", more);
  await page.waitForFunction((n) => (document.querySelector("#status")?.textContent ?? "").includes(String(n)), extras.length);
  await page.reload();
  await page.waitForSelector("#detail .overview .topics button");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, "overview.png") });

  // ---- compose each frame inside a drawn browser window ----
  const dataUrl = (f) => `data:image/png;base64,${readFileSync(join(out, "frames", f)).toString("base64")}`;
  const icon = `data:image/png;base64,${readFileSync("src/extension/icons/icon48.png").toString("base64")}`;
  const stage = await context.newPage();
  await stage.setViewportSize({ width: 1200, height: 750 });
  let k = 0;
  const list = [];
  for (const f of frames) {
    await stage.setContent(`<!doctype html><style>
      body{margin:0;width:1200px;height:750px;background:#e9e7e2;font:13px system-ui,sans-serif;overflow:hidden}
      .bar{height:44px;display:flex;align-items:center;gap:8px;padding:0 14px;background:#dedbd5;box-sizing:border-box}
      .dot{width:12px;height:12px;border-radius:50%}
      .addr{flex:1;margin:0 14px;height:28px;border-radius:14px;background:#f4f3ef;display:flex;align-items:center;padding:0 14px;color:#57534e}
      .ext{width:26px;height:26px;border-radius:7px;${f.open ? "box-shadow:0 0 0 3px #b4532a55;" : ""}}
      .bg{display:block;width:1200px;height:706px}
      kbd{position:absolute;left:24px;bottom:22px;font:600 15px system-ui;background:#1f1d1a;color:#fff;padding:7px 14px;border-radius:9px;box-shadow:0 6px 18px rgba(0,0,0,.25)}
    </style>
    <div class="bar"><span class="dot" style="background:#ec6a5e"></span><span class="dot" style="background:#f4bf4f"></span><span class="dot" style="background:#61c554"></span>
      <div class="addr">${f.after ? "back in the original conversation" : "any page"}</div><img class="ext" src="${icon}"></div>
    <img class="bg" src="${dataUrl(f.bg)}">
    <kbd>${f.label}</kbd>`);
    await stage.waitForTimeout(60);
    const name = `f${String(k++).padStart(2, "0")}.png`;
    await stage.screenshot({ path: join(out, "frames", name) });
    list.push({ file: name, ms: f.ms });
  }
  writeFileSync(join(out, "frames", "frames.json"), JSON.stringify(list));
  console.log(`wrote ${list.length} frames and stills to ${out}`);
} finally {
  await context.close();
}
