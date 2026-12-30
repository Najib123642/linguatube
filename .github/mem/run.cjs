/* temporary: how much memory a speech model needs in the browser, with different engine options */
const http = require("http"), fs = require("fs"), path = require("path");
const { execSync } = require("child_process");
const { chromium } = require("/tmp/pw/node_modules/playwright");
const dir = __dirname, ort = path.join(dir, "../../frontend/node_modules/onnxruntime-web/dist");
http.createServer((req, res) => {
  const u = req.url.split("?")[0];
  const file = u === "/" ? null : u.startsWith("/ort/") ? path.join(ort, u.slice(5)) : u === "/say.f32" ? "/tmp/say.f32" : path.join(dir, u.slice(1));
  res.setHeader("Content-Type", u === "/" ? "text/html" : /\.m?js$/.test(u) ? "text/javascript" : u.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
  res.end(file ? fs.readFileSync(file) : "<title>mem</title>");
}).listen(8099);
const rss = () => execSync("ps -A -o rss=,args=").toString().split("\n").filter((l) => /--type=renderer/.test(l)).reduce((n, l) => n + Number(l.trim().split(/\s+/)[0]), 0) / 1024;
const lean = { enableCpuMemArena: false, enableMemPattern: false, extra: { session: { disable_prepacking: "1" } } };
const variants = [
  ["default", undefined],
  ["no-optimize", { graphOptimizationLevel: "disabled" }],
  ["basic", { graphOptimizationLevel: "basic" }],
  ["lean+no-optimize", { ...lean, graphOptimizationLevel: "disabled" }],
];
(async () => {
  const ctx = await chromium.launchPersistentContext("/tmp/profile", {});
  const out = [];
  const say = (s) => { console.log(s); out.push(s); fs.writeFileSync("/tmp/smoke-out/mem.txt", out.join("\n") + "\n"); };
  for (const model of ["Xenova/whisper-small.en", "Xenova/whisper-base.en", "Xenova/whisper-small"]) {
    for (const [name, options] of variants) {
      if (model !== "Xenova/whisper-small.en" && !["default", "no-optimize", "basic"].includes(name)) continue;
      const page = await ctx.newPage();
      await page.goto("http://localhost:8099/");
      let peak = 0;
      const timer = setInterval(() => { peak = Math.max(peak, rss()); }, 150);
      const got = await page.evaluate(async ({ model, options }) => {
        const audio = new Float32Array(await (await fetch("/say.f32")).arrayBuffer());
        const w = new Worker("/out.js", { type: "module" });
        return await new Promise((res) => {
          w.onmessage = (e) => res(e.data);
          w.onerror = (e) => res({ error: e.message || "worker died" });
          setTimeout(() => res({ error: "timeout" }), 600000);
          w.postMessage({ model, dtype: "q8", options, audio });
        });
      }, { model, options }).catch((e) => ({ error: String(e.message).slice(0, 200) }));
      clearInterval(timer);
      say(`${model.split("/")[1]}  ${name}  peak=${Math.round(peak)}MB  ${JSON.stringify(got)}`);
      await page.close().catch(() => {});
    }
  }
  await ctx.close();
  process.exit(0);
})();
