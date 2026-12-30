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
  const onDisk = (f) => Number((adb(`shell run-as ${PKG} stat -c %s no_backup/models/${f}`).match(/^\d+/) || [0])[0]);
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

  await step("diag", async () => {
    page = await launch();
    page.on("worker", (w) => { logs.push("worker " + w.url().slice(-60)); w.on("console", (m) => logs.push("W " + m.text().slice(0, 300))); });
    await page.evaluate(() => localStorage.setItem("linguatube_visited", "1"));
    await page.reload(); await sleep(5000);
    await settings();
    await row(ACC).locator("button.black").click();
    ok("downloaded", await until(async () => /دانلود شده/.test(await rowText(ACC)), 400000), await rowText(ACC));
    const probe = await page.evaluate(async () => {
      const got = await window.Capacitor.Plugins.LinguaNative.modelFiles();
      const out = { root: got.root };
      for (const f of ["config.json", "onnx/encoder_model_quantized.onnx"]) {
        const url = window.Capacitor.convertFileSrc(got.root + "/Xenova/whisper-base.en/" + f);
        const run = `onmessage = async (e) => { try { const r = await fetch(e.data); const b = await r.arrayBuffer(); postMessage([r.status, b.byteLength, r.headers.get("content-type"), r.headers.get("content-length")]); } catch (x) { postMessage(String(x)); } }`;
        const w = new Worker(URL.createObjectURL(new Blob([run], { type: "text/javascript" })));
        out[f] = await new Promise((res) => { w.onmessage = (e) => res(e.data); w.postMessage(url); setTimeout(() => res("timeout"), 30000); });
        try { const r = await fetch(url); out["main " + f] = [r.status, (await r.arrayBuffer()).byteLength]; } catch (x) { out["main " + f] = String(x); }
        out.url = url;
      }
      return out;
    });
    say("probe " + JSON.stringify(probe));
    await page.click(".nav button >> nth=0"); await sleep(800);
    await airplane(true);
    await pickSpeech();
    await page.locator(".none .black").first().click(); await sleep(3000);
    await page.click('.sheet [data-model="Xenova/whisper-base.en"]');
    await page.click(".sheet .start");
    ok("offline", await until(async () => /river/i.test(await feed()), 120000), (await feed()).slice(0, 200));
    await shot("diag");
    await airplane(false);
  });
  const rest = 0;
  say("--- console errors/warnings ---");
  [...new Set(logs)].slice(0, 60).forEach(say);
  say("--- crashes ---");
  say(adb("logcat -d -s AndroidRuntime:E chromium:E Capacitor/Console:E").split("\n").filter((l) => /FATAL|Exception|linguatube/i.test(l)).slice(-25).join("\n"));
  await device.close();
  process.exit(0);
})().catch((e) => { say("CRASH " + e.stack); process.exit(0); });
