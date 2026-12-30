/* temporary: drives the installed app on an emulator (this branch is deleted afterwards) */
const { _android: android } = require("/tmp/pw/node_modules/playwright");
const { execSync } = require("child_process");
const fs = require("fs");
const OUT = "/tmp/smoke-out", PKG = "com.najib.linguatube";
const lines = [];
const say = (s) => { console.log(s); lines.push(s); fs.writeFileSync(`${OUT}/report.txt`, lines.join("\n") + "\n"); };
const ok = (n, c, x) => say(`${c ? "PASS" : "FAIL"}  ${n}${x === undefined ? "" : "  -> " + JSON.stringify(x)}`);
const adb = (c) => { try { return execSync(`adb ${c}`, { encoding: "utf8" }); } catch (e) { return String(e.stdout || e.message); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* tap something on a native screen, found by its text or description */
const tapUi = async (label, ms = 15000) => {
  const t0 = Date.now();
  do {
    adb("shell uiautomator dump /sdcard/u.xml");
    const xml = adb("shell cat /sdcard/u.xml");
    for (const node of xml.match(/<node [^>]*>/g) || []) {
      const get = (k) => (node.match(new RegExp(` ${k}="([^"]*)"`)) || [])[1] || "";
      if (label.test(get("text")) || label.test(get("content-desc"))) {
        const [x1, y1, x2, y2] = get("bounds").match(/\d+/g).map(Number);
        adb(`shell input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`);
        return true;
      }
    }
    await sleep(1000);
  } while (Date.now() - t0 < ms);
  return false;
};
const front = () => (adb("shell dumpsys activity activities").match(/(topResumedActivity|mResumedActivity)[^\n]*/) || [""])[0];

(async () => {
  adb("shell settings put global hide_error_dialogs 1");
  await sleep(20000);
  await tapUi(/^Wait$/, 1000);
  const [device] = await android.devices();
  const shot = async (n) => { fs.writeFileSync(`${OUT}/${n}.png`, await device.screenshot()); };
  const logs = [];
  const launch = async () => {
    adb(`shell am start -W -n ${PKG}/.MainActivity`);
    await sleep(3000);
    const pid = adb(`shell pidof ${PKG}`).trim();
    const view = await device.webView({ socketName: `webview_devtools_remote_${pid}` }, { timeout: 90000 });
    const page = await view.page();
    page.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push(m.text().slice(0, 300)); });
    page.on("pageerror", (e) => logs.push("PAGEERROR " + String(e).slice(0, 300)));
    await sleep(3000);
    return page;
  };
  const step = async (name, run) => { try { if (page) { for (let i = 0; i < 2 && (await page.locator(".sheet").count()); i++) { await page.keyboard.press("Escape"); await sleep(700); } } await run(); } catch (e) { ok(name, false, String(e.message || e).slice(0, 500)); await shot("x-" + name).catch(() => {}); } };
  let page;
  const serve = (n) => fs.copyFileSync(`/tmp/upd/${n}.json`, "/tmp/upd/update.json");
  const body = () => page.locator("body").innerText().catch(() => "");
  const card = () => page.locator(".card", { has: page.locator("h4", { hasText: "نسخهٔ اپ" }) });
  const settings = async () => { await page.click(".nav button >> nth=3"); await sleep(1500); };
  const relaunch = async () => { adb(`shell am force-stop ${PKG}`); await sleep(2000); page = await launch(); };
  const until = async (fn, ms) => { const t0 = Date.now(); do { if (await fn().catch(() => false)) return true; await sleep(1000); } while (Date.now() - t0 < ms); return false; };
  const row = (label) => page.locator(".row.pack", { has: page.locator("b", { hasText: label }) }).first();
  const rowText = (label) => row(label).innerText({ timeout: 5000 }).catch((e) => "? " + e.message.slice(0, 80));
  const ACC = "تشخیص صدا: دقیق", BEST = "تشخیص صدا: خیلی دقیق";
  const native = () => page.evaluate(() => window.Capacitor.Plugins.LinguaNative.modelFiles()).then((r) => r.files);
  const cacheUrls = () => page.evaluate(async () => { const out = []; for (const c of ["transformers-cache", "linguatube-parts-v1"]) for (const k of await (await caches.open(c)).keys()) out.push(decodeURIComponent(k.url)); return out; });
  const onDisk = (f) => Number((adb(`shell run-as ${PKG} stat -c %s files/models/${f}`).match(/^\d+/) || [0])[0]);
  const complete = (files, m) => ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json", "onnx/encoder_model_quantized.onnx", "onnx/decoder_model_merged_quantized.onnx"].every((f) => files.some((x) => x.name === `${m}/${f}`));
  const airplane = async (on) => { adb(`shell cmd connectivity airplane-mode ${on ? "enable" : "disable"}`); await sleep(on ? 3000 : 9000); };

  const pickSpeech = async () => {
    await page.click(".black.wide >> text=ویدیو"); await sleep(5000);
    if (!(await tapUi(/^speech\.mp4$/, 4000))) {
      await tapUi(/^Show roots$/); await sleep(1500); await tapUi(/^Downloads?$/); await sleep(2500);
      await tapUi(/^speech\.mp4$/);
    }
    await sleep(6000);
  };
  const feed = () => page.locator(".feed").innerText().catch(() => "");

  const alive = () => adb(`shell pidof ${PKG}`).trim() !== "";
  let peak = 0, watching = true;
  const watch = (async () => { while (watching) { const rss = adb("shell ps -A -o RSS,NAME").split("\n").filter((l) => /linguatube|webview.*sandboxed/i.test(l)).map((l) => Number(l.trim().split(/\s+/)[0]) || 0).reduce((a, b) => a + b, 0); peak = Math.max(peak, rss); await sleep(1500); } })();
  say("build: " + (process.env.VARIANT || "?"));
  say(adb("shell cat /proc/meminfo").split("\n").slice(0, 3).join(" | "));
  await step("setup", async () => {
    page = await launch();
    await page.evaluate(() => localStorage.setItem("linguatube_visited", "1"));
    await page.reload(); await sleep(5000);
    await settings();
    await row(BEST).locator("button.black").click();
    ok("large model downloaded", await until(async () => /دانلود شده/.test(await rowText(BEST)), 600000), await rowText(BEST));
    await page.click(".nav button >> nth=0"); await sleep(800);
    await airplane(true);
    await pickSpeech();
  });
  for (const model of ["base", "small"]) {
    if (model === "base") continue;
    await step("whole-" + model, async () => {
      peak = 0;
      await page.locator(".none .black").first().click(); await sleep(3000);
      await page.click(`.sheet [data-model="Xenova/whisper-${model}.en"]`);
      const t0 = Date.now();
      await page.click(".sheet .start");
      const got = await until(async () => !alive() || /river/i.test(await feed()), 420000);
      ok(`whole text with ${model}.en`, got && alive(), { seconds: Math.round((Date.now() - t0) / 1000), alive: alive(), peakMB: Math.round(peak / 1024) });
      await shot("whole-" + model);
    });
    await step("sentence-" + model, async () => {
      if (!alive()) { page = await launch(); }
      peak = 0;
      await page.click(".top .ttl"); await sleep(1000);
      await page.click('.sheet .item:has-text("ویرایش")'); await sleep(1000);
      await page.click('.sheet .item:has-text("تشخیص دوباره")'); await sleep(1500);
      await page.click(`.sheet [data-model="Xenova/whisper-${model}.en"]`);
      const t0 = Date.now();
      await page.click(".sheet .start");
      const got = await until(async () => !alive() || (await page.locator(".sheet .hint").allInnerTexts()).join(" ").includes("متن نو"), 420000);
      ok(`one sentence with ${model}.en`, got && alive(), { seconds: Math.round((Date.now() - t0) / 1000), alive: alive(), peakMB: Math.round(peak / 1024) });
      await shot("sentence-" + model);
    });
  }
  watching = false;
  say("--- console errors/warnings ---");
  [...new Set(logs)].slice(0, 25).forEach(say);
  say("--- crashes ---");
  say(adb("logcat -d").split("\n").filter((l) => /lowmemorykiller|lmkd|Renderer process|RenderProcessGone|Fatal signal|out of memory|OutOfMemory|has died|am_kill|Killing \d+:com\.najib|sandboxed_process.*(died|kill)/i.test(l)).slice(-30).join("\n"));
  await device.close();
  process.exit(0);
})().catch((e) => { say("CRASH " + e.stack); process.exit(0); });
