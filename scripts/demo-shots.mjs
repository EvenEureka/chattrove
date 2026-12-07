// Produces the README pictures from the built extension with made-up demo data:
//   node build.mjs && node scripts/demo-shots.mjs OUT_DIR
// then scripts/demo-gif.py turns the frames into docs/assets/demo.gif.
// MODEL_CACHE=<dir> serves the embedding model from a local copy (for the search-by-meaning picture).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const out = resolve(process.argv[2] ?? "demo-out");
mkdirSync(join(out, "frames"), { recursive: true });

import { chatPage, conv, extras, findChrome, fixture, kalman, OTHER, SIDEBAR } from "./demo-lib.mjs";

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
