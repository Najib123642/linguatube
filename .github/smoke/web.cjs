/* temporary: the website with real speech models: two videos in the line, and what the percentage does */
const http = require("http"), fs = require("fs"), path = require("path");
const { execSync } = require("child_process");
const { chromium, devices } = require("/tmp/pw/node_modules/playwright");
const dist = path.join(__dirname, "../../frontend/dist");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".png": "image/png" };
http.createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u.startsWith("/api/")) { res.statusCode = 404; return res.end("{}"); }
  let f = path.join(dist, u === "/" ? "index.html" : u);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) f = path.join(dist, "index.html");
  res.setHeader("Content-Type", types[path.extname(f)] || "application/octet-stream");
  res.end(fs.readFileSync(f));
}).listen(4300);
const out = [];
const say = (s) => { console.log(s); out.push(s); fs.writeFileSync("/tmp/smoke-out/web.txt", out.join("\n") + "\n"); };
const rss = () => Math.round(execSync("ps -A -o rss=,args=").toString().split("\n").filter((l) => /--type=renderer/.test(l)).reduce((n, l) => n + Number(l.trim().split(/\s+/)[0]), 0) / 1024);
(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
  await ctx.addInitScript(() => localStorage.setItem("linguatube_visited", "1"));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => say("PAGEERROR " + String(e).slice(0, 200)));
  page.on("console", (m) => ["error", "warning"].includes(m.type()) && say("console " + m.text().slice(0, 200)));
  page.on("crash", () => say("PAGE CRASHED"));
  const asked = [];
  ctx.on("request", (r) => /\/models\/|huggingface/.test(r.url()) && r.method() === "GET" && asked.push(r.url().replace("http://localhost:4300", "")));
  await page.goto("http://localhost:4300/"); await page.waitForTimeout(1500);
  const kept = () => page.evaluate(async () => (await (await caches.open("transformers-cache")).keys()).map((k) => k.url.split("huggingface.co/Xenova/")[1]));
  const t = Date.now();
  while (Date.now() - t < 240000 && !(await kept().catch(() => [])).some((u) => u?.includes("encoder"))) await page.waitForTimeout(2000);
  await page.waitForTimeout(8000);
  say(`ready by itself after ${Math.round((Date.now() - t) / 1000)}s, kept: ${JSON.stringify(await kept())}`);
  say(`asked: ${JSON.stringify([...new Set(asked)])}`);
  await page.setInputFiles("[data-testid=pick-many]", ["/tmp/a.mp4", "/tmp/b.mp4"]); await page.waitForTimeout(2500);
  say("sheet: " + (await page.locator(".sheet").innerText().catch(() => "none")).replace(/\n/g, " | "));
  await page.click(".sheet .start");
  const t0 = Date.now(); let last = "";
  while (Date.now() - t0 < 900000) {
    const s = await page.evaluate(() => ({
      jobs: JSON.parse(localStorage.getItem("linguatube_jobs") || "[]").map((j) => [j.title, j.status, j.error, j.detail]),
      shown: [...document.querySelectorAll(".status span, .q small, .lib .pct, .pct")].map((e) => e.textContent).join(" / "),
      bar: document.querySelector(".q.run .bar2 u, .status .bar2 u")?.style.width || "",
    })).catch((e) => ({ err: e.message.slice(0, 100) }));
    const now = JSON.stringify(s);
    if (now !== last) say(`+${((Date.now() - t0) / 1000).toFixed(0)}s ${now} rss=${rss()}MB`);
    last = now;
    if (s.jobs?.length === 2 && s.jobs.every((j) => j[1] === "done" || j[1] === "error")) break;
    await page.waitForTimeout(1500);
  }
  await page.screenshot({ path: "/tmp/smoke-out/web.png" });
  await browser.close();
  process.exit(0);
})().catch((e) => { say("CRASH " + e.stack); process.exit(0); });
