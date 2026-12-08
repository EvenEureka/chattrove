// End-to-end check of the built extension in a real Chromium:
// load it, import a bundle, search, open a result. Run with `npm run e2e`.
// Needs Chromium: set CHROME_PATH, or have Playwright's Chromium installed.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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
  conv("codex", "t1", "Review the retry logic", ["Review the retry logic in client.py.", "The backoff never resets after a success, so one outage slows every later request.\n\nReset it like this:\n\n```python\nbackoff = 1\n```\n\n- then **retry** once\n- and log `attempt`"], 7, { project: "/work/api-client" }),
];

const ext = resolve("dist/extension");
const work = await mkdtemp(join(tmpdir(), "chattrove-e2e-"));
const bundle = join(work, "bundle.ndjson");
await writeFile(bundle, [JSON.stringify({ format: "chattrove-bundle", version: 1 }), ...fixture.map((c) => JSON.stringify(c))].join("\n"));

const context = await chromium.launchPersistentContext(join(work, "profile"), {
  executablePath: findChrome(),
  headless: false,
  args: [
    "--headless=new",
    "--no-sandbox",
    `--disable-extensions-except=${ext}`,
    `--load-extension=${ext}`,
    // Nothing in this test may reach the real chat sites: a tab the extension opens by itself bypasses the simulated ones below.
    "--host-resolver-rules=MAP chatgpt.com 127.0.0.1:9, MAP claude.ai 127.0.0.1:9, MAP gemini.google.com 127.0.0.1:9",
  ],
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

  // With nothing open, the reading pane summarises the library: 5 conversations, 10 messages.
  await page.waitForFunction(() => [...document.querySelectorAll("#detail .overview .stat b")].map((b) => b.textContent).join(",").startsWith("5,10,"));
  assert.equal(await page.locator("#detail .overview .legend > span").count(), 5);
  assert.equal(await page.locator("#detail .overview .heat .col").count(), 26);
  // Appearance: a colour and a theme chosen here apply to this page at once.
  await page.click('#lookAccent .swatch[data-accent="ocean"]');
  await page.click("#lookMode button:nth-child(3)");
  await page.waitForFunction(() => document.documentElement.dataset.accent === "ocean" && document.documentElement.dataset.mode === "dark");
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()), "#7fa8f5");
  await page.click('#lookAccent .swatch[data-accent="ember"]');
  await page.click("#lookMode button:nth-child(1)");
  await page.waitForFunction(() => document.documentElement.dataset.accent === "ember" && document.documentElement.dataset.mode === "system");

  // One word said inside a coding session finds it among five assistants.
  await page.fill("#q", "aklog");
  await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 1);
  assert.equal(await page.textContent("#results li .r-title"), "qsub 作业排查");
  assert.equal(await page.textContent("#results li mark"), "aklog");

  await page.click("#results li");
  assert.equal(await page.textContent("#detail .d-title"), "qsub 作业排查");
  assert.equal(await page.textContent("#detail .cmd code"), "claude --resume s1");
  assert.equal(await page.textContent("#detail .msg.hit mark"), "aklog");

  // An answer is shown formatted: the code block, the list, bold and inline code are real elements, with the search word marked.
  await page.fill("#q", "backoff");
  await page.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "Review the retry logic");
  await page.click("#results li");
  assert.equal(await page.textContent("#detail .msg.assistant .md pre code"), "backoff = 1");
  assert.equal(await page.getAttribute("#detail .msg.assistant .md pre", "data-lang"), "python");
  assert.equal(await page.textContent("#detail .msg.assistant .md pre code mark"), "backoff");
  assert.equal(await page.locator("#detail .msg.assistant .md ul li").count(), 2);
  assert.equal(await page.textContent("#detail .msg.assistant .md li strong"), "retry");
  assert.equal(await page.textContent("#detail .msg.assistant .md li code"), "attempt");
  // One conversation saves as a Markdown note; the whole library as a zip of notes.
  const [note] = await Promise.all([page.waitForEvent("download"), page.click("#detail .d-meta >> text=Save as Markdown")]);
  assert.equal(note.suggestedFilename(), "Review the retry logic.md");
  if (await page.isHidden("#panel")) await page.click("#manage");
  const [all] = await Promise.all([page.waitForEvent("download"), page.click("#exportAll")]);
  assert.match(all.suggestedFilename(), /^chattrove-\d{4}-\d\d-\d\d\.zip$/);
  assert.match(await page.textContent("#status"), /5/);

  // A conversation that opens with a hand-off note is shown as continuing the one it names, and the other way round.
  const chained = join(work, "chained.ndjson");
  await writeFile(chained, [JSON.stringify({ format: "chattrove-bundle", version: 1 }), JSON.stringify(conv("gemini", "g9", "Abstract, third pass", ["I am picking up a conversation…\n(ChatTrove · continues claude:u1)\n\nMy next message: shorten it further", "Shorter version follows."], 0, { url: "https://gemini.google.com/app/g9" }))].join("\n"));
  await page.setInputFiles("#file", chained);
  await page.fill("#q", "shorten further");
  await page.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "Abstract, third pass");
  await page.click("#results li");
  assert.equal(await page.textContent("#detail .chain .chain-label"), "Continues");
  assert.equal((await page.textContent("#detail .chain .chain-link")).trim(), "论文摘要修改");
  await page.click("#detail .chain .chain-link");
  await page.waitForFunction(() => document.querySelector("#detail .d-title")?.textContent === "论文摘要修改");
  assert.equal(await page.textContent("#detail .chain .chain-label"), "Continued in");
  assert.equal((await page.textContent("#detail .chain .chain-link")).trim(), "Abstract, third pass");
  // Remove it again so the counts below stay as they were.
  await page.evaluate(
    () =>
      new Promise((done, fail) => {
        const open = indexedDB.open("chattrove");
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(["conversations", "heads"], "readwrite");
          tx.objectStore("conversations").delete("gemini:g9");
          tx.objectStore("heads").delete("gemini:g9");
          tx.oncomplete = () => done(null);
          tx.onerror = () => fail(tx.error);
        };
      }),
  );
  await page.reload();
  await page.waitForSelector("#results li[data-source]");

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

  // ---------- popup: type, Enter, land on the original ----------
  const newPopup = async () => {
    const p = await context.newPage();
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.setViewportSize({ width: 780, height: 560 });
    return p;
  };
  let popup = await newPopup();
  await popup.goto(`chrome-extension://${id}/ui/popup.html`);
  await popup.waitForSelector("#results li[data-source]");
  await popup.fill("#q", "时延估计");
  await popup.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "论文摘要修改");
  if (process.env.SHOT) {
    await popup.fill("#q", "retry");
    await popup.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "Review the retry logic");
    await popup.screenshot({ path: process.env.SHOT.replace(/\.png$/, "-popup.png") });
    await popup.fill("#q", "时延估计");
    await popup.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "论文摘要修改");
  }
  // Ctrl+Enter opens the conversation in the library page, already selected.
  // The popup closes itself once it has opened the page, so the key press may not get to report back.
  const [reader] = await Promise.all([context.waitForEvent("page"), popup.keyboard.press("Control+Enter").catch(() => {})]);
  await reader.waitForSelector("#detail .d-title");
  assert.equal(await reader.textContent("#detail .d-title"), "论文摘要修改");
  assert.equal(await reader.inputValue("#q"), "时延估计");
  await reader.close();
  popup = await newPopup();

  // ---------- automatic sync from a (simulated) signed-in ChatGPT tab ----------
  const remote = Array.from({ length: 7 }, (_, i) => ({
    id: `live-${i}`,
    title: `Synced chat ${i}`,
    update_time: 1790000000 + i,
    create_time: 1790000000,
    current_node: "b",
    mapping: {
      a: { id: "a", parent: null, message: { author: { role: "user" }, content: { content_type: "text", parts: [`question ${i} about zebrafish`] } } },
      b: { id: "b", parent: "a", message: { author: { role: "assistant" }, content: { content_type: "text", parts: [`answer ${i}`] } } },
    },
  }));
  let detailCalls = 0;
  await context.route("https://chatgpt.com/**", (route) => {
    const url = new URL(route.request().url());
    const json = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === "/api/auth/session") return json({ accessToken: "test-token" });
    if (url.pathname === "/backend-api/conversations") {
      if (broken) return route.fulfill({ status: 500, body: "no" });
      if (url.searchParams.get("is_archived") === "true") return json({ items: [] });
      return json({ items: remote.map(({ id, title, update_time }) => ({ id, title, update_time: new Date(update_time * 1000).toISOString() })) });
    }
    if (url.pathname === "/backend-api/gizmos/snorlax/sidebar")
      return json({ items: [{ gizmo: { gizmo: { id: "g-p-1", display: { name: "Aquarium Project" } } } }], cursor: null });
    if (url.pathname === "/backend-api/gizmos/g-p-1/conversations") return json({ items: [{ id: "live-0", update_time: remote[0].update_time }], cursor: null });
    const m = url.pathname.match(/^\/backend-api\/conversation\/(.+)$/);
    if (m) {
      detailCalls++;
      // The detail call reports an older update time than the list, as the real site sometimes does.
      const c = remote.find((r) => r.id === m[1]);
      return json({ ...c, update_time: c.update_time - 50 });
    }
    if (url.pathname === "/strict")
      return route.fulfill({ contentType: "text/html", headers: { "content-security-policy": "default-src 'none'; frame-src 'none'" }, body: "<!doctype html><title>strict</title><p>strict</p>" });
    const chat = remote.find((r) => url.pathname === `/c/${r.id}`);
    const body = chat
      ? `<main><div><p>${chat.mapping.a.message.content.parts[0]}</p></div><div><p>${chat.mapping.b.message.content.parts[0]}</p></div></main>`
      : "<p>fake</p>";
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><title>ChatGPT</title>${body}` });
  });
  let broken = false;
  const site = await context.newPage();
  await site.goto("https://chatgpt.com/");
  await popup.goto(`chrome-extension://${id}/ui/popup.html`);
  await popup.waitForFunction(() => document.querySelector('#chips .chip[data-source="chatgpt"] .n')?.textContent === "8", null, { timeout: 30000 });
  await popup.fill("#q", "zebrafish");
  await popup.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 7);
  assert.equal(detailCalls, 7);
  // Enter goes to the original conversation, and its page scrolls to and marks the message that matched.
  // (The conversation tab is opened here first: a tab opened by the extension itself would bypass the simulated site.)
  const original = await context.newPage();
  await original.goto("https://chatgpt.com/c/live-4");
  await original.waitForSelector("main p");
  await popup.fill("#q", '"question 4"');
  await popup.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 1);
  await popup.keyboard.press("Enter").catch(() => {});
  await original.waitForSelector(".chattrove-hit", { timeout: 15000 });
  assert.equal(await original.textContent(".chattrove-hit"), "question 4 about zebrafish");
  await original.close();
  if (popup.isClosed()) popup = await newPopup();
  await popup.goto(`chrome-extension://${id}/ui/popup.html`);

  // A second visit downloads nothing: the stored update time now covers the list's.
  await worker.evaluate(() => chrome.storage.local.remove("lastSync:chatgpt"));
  await site.reload();
  await site.waitForTimeout(6000);
  assert.equal(detailCalls, 7, "an unchanged conversation was downloaded again");
  // The conversation listed under a project carries the project's name and is found by it.
  await popup.fill("#q", "aquarium");
  await popup.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 1);
  assert.equal(await popup.textContent("#results li .r-title"), "Synced chat 0");
  // The selected result is previewed beside the list, with the matching message marked.
  await popup.waitForFunction(() => document.querySelector("#preview .p-title")?.textContent === "Synced chat 0" && document.querySelectorAll("#preview .msg").length === 2);

  // ---------- the search panel as a layer over the page ----------
  const openOver = (p) =>
    worker.evaluate(async (u) => {
      const [tab] = await chrome.tabs.query({ url: u });
      return globalThis.chattroveOpenSearch(tab);
    }, p.url());
  const panelOf = (p) => p.frames().find((f) => f.url().includes("/ui/popup.html"));
  assert.equal(await openOver(site), "ok");
  await site.waitForSelector("#chattrove-overlay", { state: "attached" });
  let panel = panelOf(site);
  await panel.fill("#q", "aquarium");
  await panel.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "Synced chat 0");
  await panel.waitForSelector("#preview .msg");
  if (process.env.SHOT) await site.screenshot({ path: process.env.SHOT.replace(/\.png$/, "-overlay.png") });
  // Shift+Enter adds the essentials of the selected conversation to the message box of the page under the panel. Nothing is sent.
  await panel.press("#q", "Escape");
  await site.waitForSelector("#chattrove-overlay", { state: "detached" });
  await site.evaluate(() => {
    const box = document.createElement("textarea");
    box.id = "box";
    box.value = "my draft";
    document.body.append(box);
    box.focus();
  });
  assert.equal(await openOver(site), "ok");
  panel = panelOf(site);
  await panel.fill("#q", "aquarium");
  await panel.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "Synced chat 0");
  await panel.press("#q", "Shift+Enter");
  await site.waitForFunction(() => document.querySelector("#box").value.includes("(ChatTrove · continues chatgpt:live-0)"));
  const boxText = await site.evaluate(() => document.querySelector("#box").value);
  assert.ok(boxText.startsWith("my draft\n\nFor background:"), boxText.slice(0, 60));
  assert.ok(boxText.includes("question 0 about zebrafish") && boxText.endsWith("(End of background.)"));
  await site.waitForSelector("#chattrove-overlay", { state: "detached" });
  await site.evaluate(() => document.querySelector("#box").remove());
  // A rich editor that takes the paste for itself and writes it a moment later (as Claude, Gemini and Kimi do)
  // gets the text once, not once from the paste and again typed in. Found on the real sites.
  await site.evaluate(() => {
    const box = document.createElement("div");
    box.id = "rich";
    box.contentEditable = "true";
    box.setAttribute("role", "textbox");
    box.style.minHeight = "20px";
    box.addEventListener("paste", (e) => {
      e.preventDefault();
      const text = e.clipboardData.getData("text/plain");
      setTimeout(() => box.append(text), 150);
    });
    document.body.append(box);
    box.focus();
  });
  assert.equal(await openOver(site), "ok");
  panel = panelOf(site);
  await panel.fill("#q", "aquarium");
  await panel.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "Synced chat 0");
  await panel.press("#q", "Shift+Enter");
  await site.waitForFunction(() => document.querySelector("#rich").textContent.includes("(End of background.)"));
  await site.waitForTimeout(900);
  assert.equal((await site.evaluate(() => document.querySelector("#rich").textContent)).split("(ChatTrove · continues").length - 1, 1, "the note was written twice");
  await site.waitForSelector("#chattrove-overlay", { state: "detached" });
  await site.evaluate(() => document.querySelector("#rich").remove());
  // With no message box on the page, the note is on the clipboard and the page says so.
  assert.equal(await openOver(site), "ok");
  panel = panelOf(site);
  await panel.fill("#q", "aquarium");
  await panel.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent === "Synced chat 0");
  await panel.press("#q", "Shift+Enter");
  await site.waitForFunction(() => [...document.documentElement.children].some((e) => /No message box found/.test(e.textContent ?? "")));
  await site.waitForSelector("#chattrove-overlay", { state: "detached" });
  assert.equal(await openOver(site), "ok");
  panel = panelOf(site);
  await panel.waitForSelector("#results li[data-source]");

  // Escape closes it; the shortcut pressed again while it is open closes it too.
  await panel.press("#q", "Escape");
  await site.waitForSelector("#chattrove-overlay", { state: "detached" });
  assert.equal(await openOver(site), "ok");
  assert.equal(await openOver(site), "closed");
  await site.waitForSelector("#chattrove-overlay", { state: "detached" });
  // A page that frames the panel by itself gets nothing: it stays blank without the extension's note.
  await site.evaluate((u) => {
    const f = document.createElement("iframe");
    f.id = "sneaky";
    f.src = u;
    document.body.append(f);
  }, `chrome-extension://${id}/ui/popup.html#overlay=guess`);
  await site.waitForFunction(() => document.querySelector("#sneaky")?.contentWindow?.length !== undefined);
  await site.waitForTimeout(1500);
  const sneaky = site.frames().find((f) => f.url().includes("overlay=guess"));
  assert.ok(sneaky, "the framed page did not load");
  assert.equal(await sneaky.evaluate(() => getComputedStyle(document.body).visibility), "hidden");
  assert.equal(await sneaky.locator("#results li").count(), 0);
  await site.evaluate(() => document.querySelector("#sneaky").remove());
  // A page whose own rules forbid frames: the panel still opens there, or the toolbar popup takes over.
  const strict = await context.newPage();
  await strict.goto("https://chatgpt.com/strict");
  const how = await openOver(strict);
  console.log(`overlay on a page with frame-src 'none': ${how}`);
  assert.ok(how === "ok" || how === "popup", how);
  await strict.close();

  // A sync that fails is not silent: the toolbar icon gets a mark and the popup says which site.
  const syncState = () => worker.evaluate(async () => (await chrome.storage.local.get("sync:chatgpt"))["sync:chatgpt"]?.state);
  const resync = async (want) => {
    await worker.evaluate(() => chrome.storage.local.remove(["lastSync:chatgpt", "sync:chatgpt"]));
    await site.reload();
    for (let i = 0; i < 100 && (await syncState()) !== want; i++) await site.waitForTimeout(200);
    assert.equal(await syncState(), want);
    await site.waitForTimeout(300);
  };
  broken = true;
  await resync("error");
  assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "!");
  await popup.goto(`chrome-extension://${id}/ui/popup.html`);
  await popup.waitForSelector("#status.warn");
  broken = false;
  await resync("done");
  assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "");
  await popup.goto(`chrome-extension://${id}/ui/popup.html`);
  await site.close();

  // ---------- continue in another assistant ----------
  await context.route("https://claude.ai/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.fulfill({ contentType: "application/json", body: "[]" });
    return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Claude</title><main><textarea></textarea></main>" });
  });
  await popup.fill("#q", "aklog");
  await popup.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 1);
  await popup.keyboard.press("Alt+Digit2").catch(() => {});
  await worker.evaluate(async () => {
    for (let i = 0; i < 50 && !(await chrome.storage.local.get("handoff")).handoff; i++) await new Promise((r) => setTimeout(r, 100));
  });
  const handoff = (await worker.evaluate(() => chrome.storage.local.get("handoff"))).handoff;
  assert.equal(handoff.target, "claude");
  assert.match(handoff.text, /Claude Code/);
  assert.match(handoff.text, /kinit/);
  // The new chat page writes the prepared text into its message box and does not send it.
  const newChat = await context.newPage();
  await newChat.goto("https://claude.ai/new");
  await newChat.waitForFunction(() => document.querySelector("textarea")?.value.includes("kinit"), null, { timeout: 15000 });
  assert.equal((await worker.evaluate(() => chrome.storage.local.get("handoff"))).handoff, undefined);
  await newChat.close();
  for (const p of context.pages()) if (p.url().startsWith("https://claude.ai/") || p.url().startsWith("chrome-error://")) await p.close();
  if (popup.isClosed()) popup = await newPopup();
  await popup.goto(`chrome-extension://${id}/ui/popup.html`);

  // ---------- local coding sessions, pulled from `chattrove serve` ----------
  {
    const { serve } = await import("../../src/cli/serve.ts");
    const dir = mkdtempSync(join(tmpdir(), "chattrove-serve-"));
    mkdirSync(join(dir, "claude", "p"), { recursive: true });
    const line = (role, text) => JSON.stringify({ type: role, sessionId: "served-1", cwd: "/work/demo", timestamp: "2026-12-01T10:00:00Z", message: { role, content: text } });
    writeFileSync(join(dir, "claude", "p", "served-1.jsonl"), [line("user", "how do I rebase onto main without losing the stash"), line("assistant", "stash, rebase, then pop")].join("\n"));
    const token = "e2e-token-not-a-real-secret";
    const library = join(dir, "library.ndjson");
    const server = await serve({ port: 0, token, claudeDir: join(dir, "claude"), library });
    const address = `http://127.0.0.1:${server.address().port}`;
    if (await page.isHidden("#panel")) await page.click("#manage");
    // A wrong token is reported, not ignored.
    await page.fill("#localUrl", address);
    await page.fill("#localToken", "wrong");
    await page.click("#localBtn");
    await page.waitForSelector("#localState.failed");
    assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "!");
    await page.fill("#localToken", token);
    await page.click("#localBtn");
    await page.waitForFunction(() => /Connected|已连接/.test(document.querySelector("#localState")?.textContent ?? ""));
    assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "");
    await popup.fill("#q", "rebase stash");
    await popup.waitForFunction(() => document.querySelector("#results li .r-title")?.textContent?.startsWith("how do I rebase"));
    // Nothing was handed over so far: sharing web chats is off until the box is ticked.
    assert.equal(existsSync(library), false);
    await page.check("#localShare");
    await page.click("#localBtn");
    await page.waitForFunction(() => /shared|已共享/.test(document.querySelector("#localState")?.textContent ?? ""));
    const { readLibrary } = await import("../../src/cli/library.ts");
    const sharedIds = (await readLibrary(library)).map((c) => c.id);
    assert.ok(sharedIds.includes("chatgpt:c1") && sharedIds.includes("claude:u1") && sharedIds.includes("chatgpt:live-0"));
    assert.ok(!sharedIds.some((x) => x.startsWith("claude-code:") || x.startsWith("codex:")), "only web conversations are shared");
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }

  // ---------- search by meaning ----------
  if (process.env.SEMANTIC) {
    const cache = process.env.MODEL_CACHE;
    if (cache) {
      // Serve the model from a local copy so the test does not download 118 MB each run.
      await context.route("https://huggingface.co/**", async (route) => {
        const m = new URL(route.request().url()).pathname.match(/^\/(Xenova\/[^/]+)\/resolve\/[^/]+\/(.+)$/);
        const file = m && join(cache, m[1], m[2]);
        if (file && existsSync(file)) return route.fulfill({ path: file, headers: { "access-control-allow-origin": "*" } });
        return route.continue();
      });
    }
    if (await page.isHidden("#panel")) await page.click("#manage");
    await page.click("#semanticBtn");
    const t0 = Date.now();
    await page.waitForFunction(() => /indexed|已索引/.test(document.querySelector("#semanticState")?.textContent ?? ""), null, { timeout: 240000 });
    console.log(`semantic: model loaded and ${await page.textContent("#semanticState")} in ${Math.round((Date.now() - t0) / 1000)} s`);
    // None of these words occur in the conversation; it is found by what it is about.
    await popup.goto(`chrome-extension://${id}/ui/popup.html`);
    await popup.fill("#q", "集群提交作业报错");
    await popup.waitForSelector("#results .divider", { timeout: 30000 });
    const firstByMeaning = await popup.evaluate(() => document.querySelector("#results .divider + li .r-title")?.textContent);
    assert.equal(firstByMeaning, "qsub 作业排查");
    if (process.env.SHOT) await popup.screenshot({ path: process.env.SHOT.replace(/\.png$/, "-meaning.png") });
    await popup.fill("#q", "how much should I trust a noisy sensor");
    await popup.waitForFunction(() => document.querySelector("#results .divider + li .r-title")?.textContent === "Kalman filter intuition", null, { timeout: 30000 });
  }

  // ---------- size: a realistic library still opens fast ----------
  if (process.env.SCALE) {
    const filler = "The quick brown fox jumps over the lazy dog. 这是一段用来填充长度的中文文本。";
    const big = [JSON.stringify({ format: "chattrove-bundle", version: 1 })];
    for (let i = 0; i < Number(process.env.SCALE); i++) {
      big.push(JSON.stringify(conv("chatgpt", `big-${i}`, `Bulk chat ${i}`, Array.from({ length: 12 }, (_, k) => `${filler.repeat(22)} token${i}x${k}`), 50 + (i % 300))));
    }
    const bigFile = join(work, "big.ndjson");
    await writeFile(bigFile, big.join("\n"));
    await page.click("#manage");
    await page.setInputFiles("#file", bigFile);
    await page.waitForFunction((n) => (document.querySelector("#status")?.textContent ?? "").includes(String(n)), Number(process.env.SCALE), { timeout: 120000 });
    const t0 = Date.now();
    await popup.goto(`chrome-extension://${id}/ui/popup.html`);
    await popup.waitForSelector("#results li[data-source]");
    const openMs = Date.now() - t0;
    const searchMs = await popup.evaluate(async () => {
      const q = document.querySelector("#q");
      const t = performance.now();
      q.value = "token777x3";
      q.dispatchEvent(new Event("input"));
      while (document.querySelectorAll("#results li[data-source]").length !== 1) await new Promise((r) => setTimeout(r, 5));
      return Math.round(performance.now() - t);
    });
    console.log(`scale: ${process.env.SCALE} conversations (~${Math.round(big.join("").length / 1e6)} MB): popup ready in ${openMs} ms, search in ${searchMs} ms (includes 60 ms typing delay)`);
  }
  // ---------- one text reviewed by several assistants ----------
  {
    const draft = "Hi, I'm Maya Chen, a second-year master's student. I am very passionate about machine learning.\n\nDuring my internship I helped with various tasks. My work improved the click-through rate.\n\nI also built a open-source tool called PaperTrail.";
    const closeOpened = async () => {
      for (const p of context.pages()) if (/^https:\/\/(chatgpt\.com|claude\.ai|gemini\.google\.com)\//.test(p.url()) || p.url().startsWith("chrome-error://")) await p.close();
    };
    const stored = (key) => worker.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
    const waitStored = async (key, has) => {
      for (let i = 0; i < 60; i++) {
        const v = await stored(key);
        if (v?.text?.includes(has)) return v;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`nothing under ${key} with ${has}`);
    };
    await page.click("#reviewBtn");
    await page.fill("#rvText", draft);
    await page.fill("#rvAsk", "Check my self-introduction.");
    await page.click('.rv-target[data-source="gemini"]');
    await page.click("#rvStart");
    // The same request is left for each chosen assistant, and for no other.
    const forClaude = await waitStored("handoff:claude", "(ChatTrove · review ");
    const forChatgpt = await waitStored("handoff:chatgpt", "(ChatTrove · review ");
    assert.equal(forClaude.text, forChatgpt.text);
    assert.ok(forClaude.text.startsWith("Check my self-introduction."));
    assert.ok(forClaude.text.includes(draft));
    assert.equal(await stored("handoff:gemini"), undefined);
    await page.waitForSelector(".rv-board .rv-notice");
    assert.equal(await page.locator('.rv-chip[data-state="waiting"]').count(), 2);
    // A review has the page to itself: the list of conversations and the sources panel are put away.
    assert.equal(await page.isVisible("#results"), false);
    assert.equal(await page.isVisible("#panel"), false);
    await closeOpened();
    // The assistant's new-chat page gets it in the message box; it is not sent.
    const box = await context.newPage();
    await box.goto("https://claude.ai/new");
    await box.waitForFunction(() => document.querySelector("textarea")?.value.includes("(ChatTrove · review "), null, { timeout: 15000 });
    assert.equal(await stored("handoff:claude"), undefined);
    assert.ok(await stored("handoff:chatgpt"));
    await box.close();

    // Their replies arrive through the library; each comment lands on the words it quotes.
    const replies = join(work, "replies.ndjson");
    const answered = [
      conv("claude", "rv1", "Review", [forClaude.text, '1. "very passionate about machine learning" — a cliché.\n2. "improved the click-through rate" — by how much?\n\n**General**\n\n3. Reads like a list of adjectives.'], 0, { url: "https://claude.ai/chat/rv1" }),
      conv("chatgpt", "rv2", "Review", [forChatgpt.text, '1. “My work improved the click-through rate.” Give a number.\n2. "a open-source" should be "an open-source".\n3. "words that are not there at all" read oddly.'], 0, { url: "https://chatgpt.com/c/rv2" }),
    ];
    await writeFile(replies, [JSON.stringify({ format: "chattrove-bundle", version: 1 }), ...answered.map((c) => JSON.stringify(c))].join("\n"));
    await page.setInputFiles("#file", replies);
    await page.waitForFunction(() => document.querySelectorAll(".rv-card").length === 6);
    assert.equal(await page.locator('.rv-chip[data-state="answered"]').count(), 2);
    assert.deepEqual(await page.locator(".rv-draft > .rv-mark.h2").allTextContents(), ["improved the click-through rate"]);
    assert.equal(await page.locator(".rv-draft > .rv-mark").count(), 5);
    assert.equal(await page.locator(".rv-cards h3").count(), 2);
    assert.equal(await page.locator(".rv-also").count(), 2);

    // Cross-check: each reviewer is left the other's comments, without names; its verdicts show on the cards.
    assert.equal(await page.locator(".rv-bar .seg button").count(), 3);
    await page.click("#rvCross");
    const crossForChatgpt = (await waitStored("handoff:chatgpt", "(ChatTrove · crosscheck ")).text;
    const crossForClaude = (await waitStored("handoff:claude", "(ChatTrove · crosscheck ")).text;
    assert.notEqual(crossForChatgpt, crossForClaude);
    assert.ok(crossForChatgpt.includes("a cliché.") && !crossForChatgpt.includes("Give a number."));
    assert.ok(crossForClaude.includes("Give a number.") && !crossForClaude.includes("a cliché."));
    assert.ok(!/Claude|ChatGPT/.test(crossForChatgpt + crossForClaude));
    await closeOpened();
    const labelOf = (has) => new RegExp(`\\[(c[a-z0-9]{5})\\][^\\n]*${has}`).exec(crossForChatgpt)[1];
    const verdicts = join(work, "verdicts.ndjson");
    const crossed = conv("chatgpt", "rvx1", "Cross-check", [crossForChatgpt, `[${labelOf("a cliché")}] disagree — it is short and honest.\n[${labelOf("by how much")}] agree — a number is what they remember.\n[${labelOf("list of adjectives")}] partly — true of the last paragraph only.`], 0, { url: "https://chatgpt.com/c/rvx1" });
    await writeFile(verdicts, [JSON.stringify({ format: "chattrove-bundle", version: 1 }), JSON.stringify(crossed)].join("\n"));
    await page.setInputFiles("#file", verdicts);
    await page.waitForFunction(() => document.querySelectorAll(".rv-vote").length === 3);
    assert.equal(await page.locator(".rv-card").count(), 6);
    assert.match(await page.locator(".rv-card", { hasText: "cliché" }).locator(".rv-vote.disagree").textContent(), /ChatGPT disagrees.*short and honest/);
    assert.equal(await page.locator(".rv-vote.agree").count(), 1);
    assert.equal(await page.locator(".rv-vote.partly").count(), 1);
    assert.match(await page.textContent(".rv-cross-state"), /1 of 1 .*3 /);
    // The contested ones can be looked at alone.
    await page.locator(".rv-bar .seg button", { hasText: "Contested 2" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".rv-card").length === 2);
    await page.locator(".rv-bar .seg button", { hasText: "All" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".rv-card").length === 6);

    // Accept what two reviewers agree on, dismiss one, and hand one instruction to an assistant.
    assert.equal(await page.locator(".rv-send").first().isDisabled(), true);
    await page.click("#rvAcceptAgreed");
    await page.waitForFunction(() => document.querySelectorAll('.rv-card[data-decision="accept"]').length === 2);
    await page.locator(".rv-card", { hasText: "cliché" }).locator(".rv-dismiss").click();
    await page.waitForSelector('.rv-card[data-decision="dismiss"]');
    assert.match(await page.textContent(".rv-tally"), /2 .*1 /);
    // The reviewers are offered for the rewrite, and no one else.
    assert.equal(await page.locator(".rv-send").count(), 2);
    await page.click('.rv-send[data-source="chatgpt"]');
    const note = await waitStored("handoff:chatgpt", "(ChatTrove · revise ");
    assert.match(note.text, /## Apply\n1\. /);
    assert.match(note.text, /## Do not apply[^\n]*\n- "very passionate about machine learning": a cliché\. \(Claude\)/);
    assert.ok(!note.text.includes("an open-source"));
    assert.ok(note.text.includes(draft));
    await closeOpened();

    // Decisions survive a reload, and the next round tells the reviewers what was turned down.
    await page.goto(`chrome-extension://${id}/ui/search.html#review`);
    await page.reload();
    await page.waitForSelector(".rv-row");
    assert.match(await page.textContent(".rv-row .rv-count"), /6 .*3 /);
    assert.equal(await page.locator(".rv-score .who").count(), 2);
    await page.click(".rv-row");
    await page.waitForSelector('.rv-card[data-decision="dismiss"]');
    await page.click("#rvNext");
    await page.waitForSelector("#rvText");
    assert.equal(await page.inputValue("#rvText"), draft);
    await page.fill("#rvText", draft.replace("a open-source", "an open-source"));
    await page.click("#rvStart");
    const second = await waitStored("handoff:claude", "Do not raise them again");
    assert.match(second.text, /- "very passionate about machine learning": a cliché\./);
    assert.notEqual(/review ([a-z0-9]+)\)/.exec(second.text)[1], /review ([a-z0-9]+)\)/.exec(forClaude.text)[1]);
    await closeOpened();

    // A conversation that carries a review request links to its board.
    await page.fill("#q", "words that are not there at all");
    await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 1);
    await page.click("#results li");
    await page.click(".rv-open");
    await page.waitForFunction(() => document.querySelectorAll(".rv-card").length === 6);
    await page.fill("#q", "");
    await worker.evaluate(() => chrome.storage.local.remove(["handoff:claude", "handoff:chatgpt", "handoff:gemini"]));
  }

  await popup.close();

  if (process.env.SHOT) {
    await page.fill("#q", "kalman gain");
    await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length === 1);
    await page.click("#results li");
    await page.screenshot({ path: process.env.SHOT });
    await page.fill("#q", "");
    await page.waitForFunction(() => document.querySelectorAll("#results li[data-source]").length >= 5);
    if (await page.isHidden("#panel")) await page.click("#manage");
    await page.screenshot({ path: process.env.SHOT.replace(/\.png$/, "-all.png") });
  }
  assert.deepEqual(errors, []);
  console.log("e2e ok");
} finally {
  await context.close();
  await rm(work, { recursive: true, force: true });
}
