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

  await step("start", async () => {
    page = await launch();
    await shot("01-first");
    await page.evaluate(() => localStorage.setItem("linguatube_visited", "1"));
    await page.reload(); await sleep(4000);
    await shot("02-home");
    ok("app starts and shows the Persian home", /[\u0600-\u06FF]/.test(await page.locator("body").innerText()), await page.evaluate(() => [location.href, navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0], innerWidth, innerHeight]));
    ok("no service worker inside the app", (await page.evaluate(async () => (await navigator.serviceWorker?.getRegistrations?.())?.length ?? 0)) === 0);
  });

  await step("settings", async () => {
    await page.click(".nav button >> nth=3"); await sleep(1500);
    await page.locator(".row.pack").first().scrollIntoViewIfNeeded();
    await shot("03-settings");
    const rows = await page.locator(".row.pack").allInnerTexts();
    ok("fast model listed as inside the app", rows.some((r) => r.includes("سریع") && r.includes("آماده")), rows.map((r) => r.replace(/\n/g, " | ")));
    await page.click(".nav button >> nth=0"); await sleep(800);
  });

  await step("offline-subtitles", async () => {
    adb("shell cmd connectivity airplane-mode enable"); await sleep(3000);
    ok("network is off", !/1 received/.test(adb("shell ping -c 1 -W 2 8.8.8.8")));
    await page.click(".black.wide >> text=ویدیو"); await sleep(5000);
    await shot("04-picker");
    if (!(await tapUi(/^speech\.mp4$/, 4000))) {
      say("roots: " + (await tapUi(/^Show roots$/))); await sleep(1500);
      await shot("04c-roots");
      say("downloads: " + (await tapUi(/^Downloads?$/))); await sleep(2500);
      await shot("04d-downloads");
      ok("file chosen in the phone's picker", await tapUi(/^speech\.mp4$/));
    }
    await sleep(6000);
    await shot("05-picked");
    ok("picked video opens", await page.evaluate(() => { const v = document.querySelector(".vcard video"); return !!v && v.videoWidth > 0 && v.duration > 3; }));
    const stored = await page.evaluate(() => new Promise(async (res) => { if (!(await indexedDB.databases()).some((d) => d.name === "linguatube")) return res({ keys: [] }); const r = indexedDB.open("linguatube", 1); r.onsuccess = () => { const s = r.result.transaction("videos").objectStore("videos"); const k = s.getAllKeys(); k.onsuccess = () => { const h = k.result.find((x) => String(x).endsWith("#h")); if (!h) return res({ keys: k.result.map(String) }); const g = s.get(h); g.onsuccess = () => res({ keys: k.result.map(String), handle: g.result }); }; }; }));
    ok("lasting pointer to the file saved, no copy", !!stored.handle?.native && stored.keys.length === 1, stored);
    const t0 = Date.now();
    await page.locator(".black.wide").first().click();
    let text = "";
    while (Date.now() - t0 < 240000) { text = await page.locator("body").innerText(); if (/river/i.test(text)) break; await sleep(2000); }
    await sleep(4000);
    await shot("06-subtitles");
    text = await page.locator("body").innerText();
    ok("offline: real speech model made English subtitles", /river/i.test(text), { seconds: Math.round((Date.now() - t0) / 1000), heard: await page.locator(".step").allInnerTexts().catch(() => []) });
  });

  await step("reopen", async () => {
    adb(`shell am force-stop ${PKG}`); await sleep(2000);
    page = await launch();
    await page.click(".nav button >> nth=1"); await sleep(1500);
    await shot("07-library");
    await page.locator(".vrow button").first().click(); await sleep(6000);
    await shot("08-reopened");
    ok("after closing the app the video opens again without any picker", front().includes(PKG) && (await page.evaluate(() => { const v = document.querySelector(".vcard video"); return !!v && v.videoWidth > 0 && v.duration > 3; })), front());
    ok("its subtitles are still there", /river/i.test(await page.locator("body").innerText()));
    await page.evaluate(() => { const v = document.querySelector(".vcard video"); v.currentTime = 2; return v.play().catch(() => {}); }); await sleep(2500);
    ok("video plays and seeks", (await page.evaluate(() => document.querySelector(".vcard video").currentTime)) > 2.5);
  });

  await step("translate-online", async () => {
    adb("shell cmd connectivity airplane-mode disable"); await sleep(12000);
    let got = [];
    for (let i = 0; i < 20; i++) { got = await page.locator(".step .tr").allInnerTexts().catch(() => []); if (got.some((x) => /[\u0600-\u06FF]/.test(x))) break; await sleep(3000); }
    await shot("09-translated");
    ok("online: Persian translation arrives through the website's API", got.some((x) => /[\u0600-\u06FF]/.test(x)), got.slice(0, 3));
  });

  await step("youtube", async () => {
    await page.reload(); await sleep(5000);
    await page.fill("form.field input", "https://www.youtube.com/watch?v=jNQXAC9IVRw");
    await page.press("form.field input", "Enter"); await sleep(12000);
    await shot("10-youtube");
    const frame = page.frames().find((f) => f.url().includes("youtube.com/embed"));
    ok("YouTube player loads inside the app", !!frame, frame ? (await frame.locator("body").innerText().catch(() => "")).slice(0, 200) : page.frames().map((f) => f.url().slice(0, 80)));
  });

  say("--- console errors/warnings ---");
  [...new Set(logs)].slice(0, 25).forEach(say);
  say("--- crashes ---");
  say(adb("logcat -d -s AndroidRuntime:E chromium:E Capacitor/Console:E").split("\n").filter((l) => /FATAL|Exception|linguatube/i.test(l)).slice(-25).join("\n"));
  await device.close();
  process.exit(0);
})().catch((e) => { say("CRASH " + e.stack); process.exit(0); });
