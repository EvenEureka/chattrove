// Shared by the scripts that record the README pictures: made-up demo data, a stand-in chat page, the browser.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const root = join(homedir(), ".cache", "ms-playwright");
  for (const d of readdirSync(root).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
    const p = join(root, d, "chrome-linux64", "chrome");
    if (existsSync(p)) return p;
  }
  throw new Error("Chromium not found; set CHROME_PATH");
}

export const DAY = 86_400_000;
export const now = Date.now();
export const conv = (source, id, title, texts, ageDays, extra = {}) => ({
  id: `${source}:${id}`, source, nativeId: id, title,
  createdAt: now - ageDays * DAY, updatedAt: now - ageDays * DAY,
  messages: texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text })), ...extra,
});

export const kalman = [
  "My position filter keeps drifting after a few minutes. Where should I start looking?",
  "Start with the two noise settings. If the process noise is set too low, the filter trusts its own prediction too much and ignores what the sensor says.",
  "The sensor is a cheap GPS, about 3 m of error.",
  "Then tell the filter that: set the measurement noise from that 3 m figure and leave the process noise as the thing you tune.",
  "What does the Kalman gain actually do with those two numbers?",
  "Think of the Kalman gain as a trust dial between your prediction and the new measurement. Noisy sensor, small gain: the estimate barely moves. Confident sensor, large gain: the estimate jumps to the reading.",
  "So if my estimate lags behind the truth, the gain is too small?",
  "Yes. Raise the process noise a little and watch the gain grow until the lag is gone.",
];

export const fixture = [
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
export const extras = [];
for (let i = 0; i < 46; i++) {
  const [source, title] = EXTRA[i % EXTRA.length];
  const age = 8 + ((i * 37) % 170) + (i % 3 === 0 ? 0 : (i * 5) % 9);
  extras.push(conv(source, `x${i}`, i < EXTRA.length ? title : `${title} (${Math.floor(i / EXTRA.length) + 1})`, ["Notes on this, please.", "Here is a short summary with the main points in order."], age,
    source === "claude-code" || source === "codex" ? { project: "/work/upload-client" } : { url: `https://example.invalid/${i}` }));
}

// A plain chat page, not any real product's interface.
export const chatPage = (title, messages, sidebar, composer = false) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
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
<main><div class="col">${messages.map((m, i) => `<div class="${i % 2 ? "a" : "u"}"><p>${m}</p></div>`).join("")}</div>${composer
  ? `<textarea class="box" placeholder="Message…" rows="1" style="display:block;width:100%;box-sizing:border-box;font:13.5px/1.5 system-ui,sans-serif;color:#1f2328;resize:none;outline:none;max-height:400px;overflow:hidden" oninput="this.style.height='auto';this.style.height=this.scrollHeight+'px'"></textarea>`
  : `<div class="box">Message…</div>`}</main>`;
export const SIDEBAR = ["Position filter keeps drifting", "Sourdough starter schedule", "Birthday gift ideas", "Regex for dates", "Tax form question", "Python packaging", "Trip to Kyoto"];
export const OTHER = ["What should I read after Dune?", "If you liked the politics, try The Left Hand of Darkness. If you liked the scale, try Hyperion."];
