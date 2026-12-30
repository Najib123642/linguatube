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

  await step("old-app", async () => {
    page = await launch();
    await page.evaluate(() => { localStorage.setItem("linguatube_visited", "1"); localStorage.setItem("smoke_sentinel", "kept"); });
    await page.reload(); await sleep(5000);
    await settings();
    await row(ACC).locator("button.black").click();
    const got = await until(async () => /دانلود شده/.test(await rowText(ACC)), 400000);
    await shot("01-old-downloaded");
    ok("OLD app: a model is downloaded", got, await rowText(ACC));
    const card = page.locator(".card", { has: page.locator("h4", { hasText: "نسخهٔ اپ" }) });
    const full = await until(async () => (await card.locator("button", { hasText: "دانلود اپ جدید" }).count()) === 1, 40000);
    ok("OLD app: says the whole new app is needed", full, await card.innerText().catch(() => ""));
  });

  await step("upgrade", async () => {
    adb(`shell am force-stop ${PKG}`);
    const out = adb(`install -r "${process.env.NEW_APK}"`);
    ok("new APK installs over the old one", /Success/.test(out), out.trim().slice(-200));
    page = await launch();
    ok("app data kept", (await page.evaluate(() => localStorage.getItem("smoke_sentinel"))) === "kept");
    const moved = await until(async () => complete(await native(), "Xenova/whisper-base.en"), 240000);
    ok("downloaded model moved into the app's own folder", moved, (await native()).map((f) => `${f.name}:${f.size}`));
    await settings(); await sleep(3000);
    ok("and it still shows as downloaded", /دانلود شده/.test(await rowText(ACC)), await rowText(ACC));
    await relaunch(); await sleep(8000);
    ok("next start: the old cache copy is gone", !(await cacheUrls()).some((u) => u.includes("/whisper-base.en/")), (await cacheUrls()).slice(0, 5));
    await page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });
    await relaunch(); await settings(); await sleep(3000);
    await shot("02-after-cache-wipe");
    ok("web cache wiped (what Android does when low on space): model still there", /دانلود شده/.test(await rowText(ACC)), await rowText(ACC));
  });

  const F = "Xenova/whisper-small.en/onnx";
  const bytes = () => onDisk(`${F}/encoder_model_quantized.onnx.part`) || onDisk(`${F}/encoder_model_quantized.onnx`);
  const decoded = () => onDisk(`${F}/decoder_model_merged_quantized.onnx.part`) || onDisk(`${F}/decoder_model_merged_quantized.onnx`);
  await step("resume", async () => {
    adb("emu network speed 24000:24000"); await sleep(2000);
    await row(BEST).locator("button.black").click();
    const started = await until(async () => bytes() > 8 * 1048576, 240000);
    ok("large model download started", started, { encoder: bytes(), text: await rowText(BEST) });
    adb(`shell am force-stop ${PKG}`); await sleep(2000);
    const kept = bytes(), keptDec = decoded();
    page = await launch(); await settings(); await sleep(4000);
    await shot("03-after-kill");
    ok("app closed mid-download: the part is kept and shown", kept > 8 * 1048576 && /ادامه/.test(await rowText(BEST)), { kept, keptDec, text: await rowText(BEST) });
    await page.evaluate(() => { window.__p = []; window.Capacitor.Plugins.LinguaNative.addListener("modelProgress", (e) => window.__p.push([e.name.split("/").pop(), e.done, e.total])); });
    await row(BEST).locator("button.black").click();
    await until(async () => (await page.evaluate(() => window.__p.length)) > 2, 90000);
    const first = await page.evaluate(() => window.__p[0]);
    const had = first[0].startsWith("encoder") ? kept : keptDec;
    ok("it carries on from where it stopped, not from zero", first[1] >= had && had > 0, { first, had });
    await airplane(true);
    const a = bytes() + decoded(); await sleep(20000); const b = bytes() + decoded();
    await shot("04-offline");
    ok("internet off: nothing is lost", b >= a && a > kept, { a, b, text: await rowText(BEST) });
    await airplane(false);
    adb("emu network speed full");
    const done = await until(async () => /دانلود شده/.test(await rowText(BEST)), 500000);
    await shot("05-finished");
    ok("internet back: finishes by itself", done, await rowText(BEST));
    const want = JSON.parse(fs.readFileSync("/tmp/hf-small.json", "utf8"));
    for (const f of ["encoder_model_quantized.onnx", "decoder_model_merged_quantized.onnx"]) {
      const sha = adb(`shell run-as ${PKG} sha256sum files/models/${F}/${f}`).split(/\s+/)[0];
      ok(`resumed file is byte-for-byte right: ${f}`, sha === want.find((x) => x.path === `onnx/${f}`).lfs.oid, sha.slice(0, 16));
    }
  });

  const pickSpeech = async () => {
    await page.click(".black.wide >> text=ویدیو"); await sleep(5000);
    if (!(await tapUi(/^speech\.mp4$/, 4000))) {
      await tapUi(/^Show roots$/); await sleep(1500); await tapUi(/^Downloads?$/); await sleep(2500);
      await tapUi(/^speech\.mp4$/);
    }
    await sleep(6000);
  };
  const feed = () => page.locator(".feed").innerText().catch(() => "");

  await step("offline-extract", async () => {
    await page.click(".nav button >> nth=0"); await sleep(800);
    await airplane(true);
    await pickSpeech();
    await page.locator(".none .black").first().click(); await sleep(3000);
    await shot("06-sheet");
    ok("extracting first shows the choices", (await page.locator(".sheet.make [data-model]").count()) === 5, await page.locator(".sheet").innerText().catch(() => ""));
    await page.click('.sheet [data-model="Xenova/whisper-base.en"]');
    const t0 = Date.now();
    await page.click(".sheet .start");
    const got = await until(async () => /river/i.test(await feed()), 300000);
    await sleep(3000); await shot("07-subtitles");
    ok("offline text with a model the app keeps itself", got, { seconds: Math.round((Date.now() - t0) / 1000), text: (await feed()).slice(0, 200) });
  });

  await step("one-sentence", async () => {
    await page.click(".top .ttl"); await sleep(800);
    await page.click('.sheet .item:has-text("ویرایش")'); await sleep(1000);
    await page.click('.sheet .item:has-text("تشخیص دوباره")'); await sleep(1500);
    const picked = () => page.locator('.sheet [aria-checked="true"][data-model]').getAttribute("data-model");
    ok("little memory: the large model is not picked by itself", (await picked()) === "Xenova/whisper-base.en", { picked: await picked(), memory: await page.evaluate(() => navigator.deviceMemory) });
    await page.click('.sheet [data-model="Xenova/whisper-small.en"]'); await sleep(500);
    ok("little memory: choosing the large model warns", (await page.locator(".sheet .models [role=alert]").count()) === 1);
    await shot("08a-warning");
    await page.click('.sheet [data-model="Xenova/whisper-base.en"]');
    await page.click(".sheet .start");
    const got = await until(async () => (await page.locator(".sheet .two .black, .sheet mark, .sheet .hint").allInnerTexts()).join(" ").match(/متن نو/) !== null, 300000);
    await shot("08-one-sentence");
    ok("one sentence recognised again, offline, with the downloaded model", got, (await page.locator(".sheet").innerText().catch(() => "")).slice(0, 300));
    await page.goBack(); await sleep(800);
  });

  await step("whole-again", async () => {
    await page.click(".top .ttl"); await sleep(800);
    await page.click('.sheet .item:has-text("تشخیص دوباره")'); await sleep(2000);
    await shot("09-again");
    ok("again: little memory keeps the smaller model", (await page.locator('.sheet [aria-checked="true"][data-model]').getAttribute("data-model")) === "Xenova/whisper-base.en");
    await page.click(".sheet .start");
    const got = await until(async () => (await page.locator(".status .black").count()) === 1 && /river/i.test(await feed()), 400000);
    await shot("10-again-done");
    ok("whole text recognised again, with the comparison offered", got, (await page.locator(".status").innerText().catch(() => "")));
    await airplane(false);
  });

  say("--- console errors/warnings ---");
  [...new Set(logs)].slice(0, 25).forEach(say);
  say("--- crashes ---");
  say(adb("logcat -d -s AndroidRuntime:E chromium:E Capacitor/Console:E").split("\n").filter((l) => /FATAL|Exception|linguatube/i.test(l)).slice(-25).join("\n"));
  await device.close();
  process.exit(0);
})().catch((e) => { say("CRASH " + e.stack); process.exit(0); });
