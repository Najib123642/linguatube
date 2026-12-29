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
  const step = async (name, run) => { try { await run(); } catch (e) { ok(name, false, String(e.message || e).slice(0, 500)); await shot("x-" + name).catch(() => {}); } };
  let page;
  const serve = (n) => fs.copyFileSync(`/tmp/upd/${n}.json`, "/tmp/upd/update.json");
  const body = () => page.locator("body").innerText().catch(() => "");
  const card = () => page.locator(".card", { has: page.locator("h4", { hasText: "نسخهٔ اپ" }) });
  const settings = async () => { await page.click(".nav button >> nth=3"); await sleep(1500); };
  const version = async () => ((await card().locator("h4").innerText({ timeout: 5000 }).catch(() => "")).match(/1\.0\.\d+/) || [""])[0];
  const relaunch = async () => { adb(`shell am force-stop ${PKG}`); await sleep(2000); page = await launch(); };
  const until = async (fn, ms) => { const t0 = Date.now(); do { if (await fn().catch(() => false)) return true; await sleep(1500); } while (Date.now() - t0 < ms); return false; };

  await step("banner", async () => {
    page = await launch();
    await page.evaluate(() => localStorage.setItem("linguatube_visited", "1"));
    await page.reload(); await sleep(6000);
    await shot("01-home");
    ok("home shows that a new version is ready", /نسخهٔ جدید آماده است/.test(await page.locator(".install-banner").innerText({ timeout: 15000 })));
    await settings();
    ok("app is version 100 before the update", (await version()) === "1.0.100", await version());
    await shot("02-available");
  });

  await step("update", async () => {
    await card().locator("button", { hasText: /^آپدیت$/ }).click();
    const back = await until(async () => { if (!(await page.locator(".nav").count())) return false; await settings(); return (await version()) === "1.0.101"; }, 120000);
    await shot("03-updated");
    ok("small update installs and the app restarts as 101", back, await version());
    const files = await page.evaluate(async () => Promise.all(["/models/Xenova/whisper-tiny.en/config.json", "/models/Xenova/whisper-tiny.en/onnx/encoder_model_quantized.onnx"].map(async (u) => { const r = await fetch(u); return [r.status, (await r.arrayBuffer()).byteLength]; })));
    ok("the speech model is there after the update", files.every(([s, n]) => s === 200 && n > 100), files);
    await relaunch(); await settings(); await sleep(4000);
    ok("still 101 after closing the app", (await version()) === "1.0.101", await version());
    ok("and it says this is the newest", /آخرین نسخه را دارید/.test(await card().innerText()));
  });

  await step("offline-subtitles", async () => {
    await page.click(".nav button >> nth=0"); await sleep(800);
    adb("shell cmd connectivity airplane-mode enable"); await sleep(3000);
    await page.click(".black.wide >> text=ویدیو"); await sleep(5000);
    if (!(await tapUi(/^speech\.mp4$/, 4000))) {
      await tapUi(/^Show roots$/); await sleep(1500); await tapUi(/^Downloads?$/); await sleep(2500);
      await tapUi(/^speech\.mp4$/);
    }
    await sleep(6000);
    const t0 = Date.now();
    await page.locator(".black.wide").first().click();
    await until(async () => /river/i.test(await body()), 240000);
    await sleep(3000);
    await shot("04-subtitles");
    ok("updated app still makes subtitles offline", /river/i.test(await body()), { seconds: Math.round((Date.now() - t0) / 1000) });
    adb("shell cmd connectivity airplane-mode disable"); await sleep(8000);
  });

  await step("damaged", async () => {
    serve(105); await relaunch(); await settings(); await sleep(3000);
    await card().locator("button", { hasText: /^آپدیت$/ }).click();
    const said = await until(async () => /آپدیت تمام نشد/.test(await card().innerText()), 60000);
    ok("a damaged download is refused and the version stays", said && (await version()) === "1.0.101", await card().innerText());
  });

  await step("missing-big-file", async () => {
    serve(104); await relaunch(); await settings(); await sleep(3000);
    await card().locator("button", { hasText: /^آپدیت$/ }).click();
    const said = await until(async () => (await card().locator("button", { hasText: "دانلود اپ جدید" }).count()) === 1, 90000);
    await shot("05-needs-apk");
    ok("an update needing new big files asks for the whole app", said, await card().innerText());
  });

  await step("broken", async () => {
    serve(102); await relaunch(); await settings(); await sleep(3000);
    await card().locator("button", { hasText: /^آپدیت$/ }).click();
    const broke = await until(async () => /broken/.test(await body()), 90000);
    await shot("06-broken");
    const t0 = Date.now();
    const back = await until(async () => { if (!(await page.locator(".nav").count())) return false; await settings(); return (await version()) === "1.0.101"; }, 120000);
    await shot("07-rolled-back");
    ok("a broken update is dropped by itself, back to 101", broke && back, { broke, seconds: Math.round((Date.now() - t0) / 1000), now: await version() });
  });

  await step("broken-then-closed", async () => {
    serve(106); await relaunch(); await settings(); await sleep(3000);
    await card().locator("button", { hasText: /^آپدیت$/ }).click();
    const broke = await until(async () => /broken/.test(await body()), 90000);
    await relaunch(); const second = /broken/.test(await body());
    await relaunch(); await settings();
    await shot("08-after-restarts");
    ok("closed while broken: the second start is back to 101", broke && (await version()) === "1.0.101", { broke, second, now: await version() });
  });

  await step("new-apk", async () => {
    serve(103); await relaunch(); await settings(); await sleep(3000);
    await card().locator("button", { hasText: "دانلود اپ جدید" }).click(); await sleep(7000);
    await shot("09-browser");
    ok("a Java change opens the download in the phone's browser", !front().includes(PKG), front());
  });

  say("--- console errors/warnings ---");
  [...new Set(logs)].slice(0, 25).forEach(say);
  say("--- crashes ---");
  say(adb("logcat -d -s AndroidRuntime:E chromium:E Capacitor/Console:E").split("\n").filter((l) => /FATAL|Exception|linguatube/i.test(l)).slice(-25).join("\n"));
  await device.close();
  process.exit(0);
})().catch((e) => { say("CRASH " + e.stack); process.exit(0); });
