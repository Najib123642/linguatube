/* temporary: drives the installed app on an emulator */
const { _android: android } = require("/tmp/pw/node_modules/playwright");
const { execSync } = require("child_process");
const fs = require("fs");
const OUT = "/tmp/smoke-out", PKG = "com.najib.linguatube";
const lines = [];
const say = (s) => { console.log(s); lines.push(s); fs.writeFileSync(`${OUT}/report.txt`, lines.join("\n") + "\n"); };
const ok = (n, c, x) => say(`${c ? "PASS" : "FAIL"}  ${n}${x === undefined ? "" : "  -> " + JSON.stringify(x)}`);
const adb = (c) => { try { return execSync(`adb ${c}`, { encoding: "utf8" }); } catch (e) { return String(e.stdout || e.message); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

(async () => {
  adb("shell settings put global hide_error_dialogs 1");
  await sleep(20000);
  await tapUi(/^Wait$/, 1000);
  say("cores " + adb("shell nproc").trim());
  const [device] = await android.devices();
  const shot = async (n) => { fs.writeFileSync(`${OUT}/${n}.png`, await device.screenshot()); };
  const logs = [];
  adb("logcat -c");
  adb(`shell am start -W -n ${PKG}/.MainActivity`);
  await sleep(4000);
  const pid = adb(`shell pidof ${PKG}`).trim();
  const view = await device.webView({ socketName: `webview_devtools_remote_${pid}` }, { timeout: 90000 });
  const page = await view.page();
  page.on("console", (m) => { if (["error", "warning"].includes(m.type())) logs.push(m.text().slice(0, 300)); });
  page.on("pageerror", (e) => logs.push("PAGEERROR " + String(e).slice(0, 300)));
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await sleep(3000);

  const step = async (name, run) => {
    try { await run(); }
    catch (e) { ok(name, false, String(e.message || e).slice(0, 600)); await shot("x-" + name).catch(() => {}); }
    for (let i = 0; i < 3 && (await page.locator(".sheet").count().catch(() => 0)); i++) { await page.keyboard.press("Escape"); await sleep(700); }
  };
  const until = async (fn, ms) => { const t0 = Date.now(); do { if (await fn().catch(() => false)) return true; await sleep(1000); } while (Date.now() - t0 < ms); return false; };
  const chooseFile = async (name) => {
    const rx = new RegExp("^" + name.replace(".", "\\.") + "$");
    await sleep(3000);
    if (!(await tapUi(rx, 4000))) { await tapUi(/^Show roots$/); await sleep(1500); await tapUi(/^Downloads?$/); await sleep(2500); await tapUi(rx); }
    await sleep(6000);
  };
  const another = async (name) => {
    await page.click('.top button[aria-label="ویدیوی تازه"]'); await sleep(1200);
    await page.locator(".sheet .item").first().click();
    await chooseFile(name);
  };
  const state = () => page.evaluate(() => ({
    jobs: JSON.parse(localStorage.getItem("linguatube_jobs") || "[]").map((j) => [j.title, j.status, j.error || ""]),
    n: document.querySelectorAll(".feed .ln").length,
    status: document.querySelector(".status span")?.textContent || "",
    bar: document.querySelector(".status .bar2 u")?.style.width || "",
    running: !!document.querySelector(".status .bar2"),
  }));
  /* follows one extraction to its end, writing down every change */
  const watch = async (label, ms) => {
    const t0 = Date.now(); let last = "", first = 0, firstShot = false;
    const counts = [];
    while (Date.now() - t0 < ms) {
      const s = await state().catch((e) => ({ err: String(e.message).slice(0, 150), jobs: [] }));
      const now = JSON.stringify([s.n, s.status, s.bar, s.err]);
      if (now !== last) say(`${label} +${Math.round((Date.now() - t0) / 1000)}s lines=${s.n} bar=${s.bar} ${s.status}`);
      last = now;
      if (s.n && !first) first = Math.round((Date.now() - t0) / 1000);
      if (s.n && s.running && !firstShot) { firstShot = true; await shot(label + "-live"); }
      counts.push(s.n);
      const job = (s.jobs || [])[s.jobs.length - 1];
      if (job && (job[1] === "done" || job[1] === "error") && !s.running) return { seconds: Math.round((Date.now() - t0) / 1000), first, steps: new Set(counts).size, job, n: s.n };
      await sleep(2000);
    }
    return { timeout: true, ...(await state().catch(() => ({}))) };
  };
  const transcript = () => page.evaluate(() => {
    const keys = Object.keys(localStorage).filter((k) => /^linguatube_ltr_|^linguatube_tr_/.test(k));
    return keys.map((k) => [k.slice(0, 50), localStorage.getItem(k).slice(0, 1500)]);
  });

  await step("start", async () => {
    await page.evaluate(() => localStorage.setItem("linguatube_visited", "1"));
    await page.reload(); await sleep(6000);
    const popup = await until(async () => (await page.locator(".sheet .updq").count()) === 1, 40000);
    await shot("00-update-popup");
    ok("a newer version is asked about by itself, with its size", popup && (await page.locator(".sheet .updsize").count()) === 1, await page.locator(".sheet").innerText().catch(() => "no popup"));
    if (popup) { await page.click(".sheet .two .soft"); await sleep(800); }
    ok("later closes it", (await page.locator(".sheet .updq").count()) === 0);
  });

  await step("two-audio", async () => {
    await page.click(".black.wide >> text=ویدیو");
    await chooseFile("two.mp4");
    await shot("01-two");
    const has = await until(async () => (await page.locator(".aud").count()) === 1, 60000);
    ok("two audio languages are offered", has, await page.locator(".aud").innerText().catch(() => ""));
    await page.click(".aud"); await sleep(800);
    await shot("02-audio-sheet");
    await page.click(".sheet .radio >> nth=1");
    const ready = await until(async () => (await page.locator(".vcard audio").count()) === 1, 90000);
    await page.keyboard.press("Escape"); await sleep(1000);
    await page.evaluate(() => void document.querySelector("video").play()); await sleep(5000);
    const v = await page.evaluate(() => { const v = document.querySelector(".vcard video"), a = document.querySelector(".vcard audio"); return { t: v.currentTime, muted: v.muted, paused: v.paused, a: a && { t: a.currentTime, paused: a.paused } }; });
    ok("the second language plays with the picture", ready && v.muted && v.a && !v.a.paused && Math.abs(v.a.t - v.t) < 0.6, v);
    await shot("03-second-audio");
    await page.click(".vcard .exp"); await sleep(2000);
    await page.evaluate(() => void document.querySelector("video").play()); await sleep(5000);
    ok("full screen: controls leave while playing", (await page.locator(".fbar").count()) === 0);
    const box = await page.locator(".ftap").boundingBox();
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.3); await sleep(500);
    await shot("04-full");
    ok("a tap shows the bar and the video goes on", (await page.locator(".fbar").count()) === 1 && !(await page.evaluate(() => document.querySelector("video").paused)));
    adb("shell input keyevent 4"); await sleep(2000);
    ok("the phone's back button leaves full screen", (await page.locator(".fbox.full").count()) === 0);
    await page.evaluate(() => document.querySelector("video").pause());
  });

  await step("two-languages", async () => {
    await another("mix.mp4");
    await page.locator(".none .black").first().click(); await sleep(2500);
    await page.click('.sheet .langs button[data-lang="mix"]'); await sleep(500);
    await page.click('.sheet [data-model="Xenova/whisper-base"]').catch(() => {});
    await shot("05-sheet");
    await page.click(".sheet .start");
    const r = await watch("mix", 600000);
    await sleep(3000);
    await shot("06-mix-done");
    ok("two languages: finished", r.job && r.job[1] === "done", r);
    ok("the second language has its own colour", (await page.locator(".feed .ln.t1").count()) > 0 && (await page.locator(".feed .ln:not(.t1)").count()) > 0);
    say("text: " + (await page.locator(".feed").innerText()).slice(0, 900).replace(/\n/g, " | "));
  });

  await step("pencil", async () => {
    await page.locator(".feed .ln .w").nth(1).click(); await sleep(1000);
    await shot("07-word");
    await page.click(".sheet .pen"); await sleep(700);
    const old = await page.inputValue(".sheet .fix textarea");
    await page.fill(".sheet .fix textarea", old + " correctedword");
    await shot("08-edit");
    await page.click(".sheet .fix .black"); await sleep(5000);
    await shot("09-edited");
    const first = await page.locator(".feed").innerText();
    ok("a corrected sentence is kept", /correctedword/.test(first), { old });
  });

  await step("long", async () => {
    await another("long.mp4");
    await page.locator(".none .black").first().click(); await sleep(2500);
    await page.click('.sheet .langs button[data-lang="en"]').catch(() => {});
    await page.click('.sheet .langs button:has-text("English")').catch(() => {});
    await page.click('.sheet [data-model="Xenova/whisper-base.en"]').catch(() => {});
    say("sheet: " + (await page.locator(".sheet").innerText()).slice(0, 600).replace(/\n/g, " | "));
    await page.click(".sheet .start");
    const r = await watch("long", 900000);
    await sleep(3000);
    await shot("10-long-done");
    ok("a long video: finished", r.job && r.job[1] === "done", r);
    const dur = await page.evaluate(() => document.querySelector("video").duration);
    say(`long: ${Math.round(dur)}s of sound in ${r.seconds}s (with the model download), first lines after ${r.first}s`);
    ok("text arrives piece by piece", r.steps >= 5, r.steps);
    await page.locator(".status").innerText().catch(() => "");
  });

  /* the same long video again: the model is on the phone now, so this is the engine's own speed */
  await step("long-again", async () => {
    await page.click(".top .ttl"); await sleep(800);
    await page.click('.sheet .item:has-text("تشخیص دوباره")'); await sleep(2500);
    await page.click('.sheet [data-model="Xenova/whisper-base.en"]').catch(() => {});
    await page.click(".sheet .start"); await sleep(1500);
    const r = await watch("again", 900000);
    say("long-again " + JSON.stringify(r));
  });

  ok("the native engine was used (no fall back to the web one)", !logs.some((l) => /native speech engine/.test(l)), logs.filter((l) => /native|speech/i.test(l)).slice(0, 5));
  say("--- console errors/warnings ---");
  [...new Set(logs)].slice(0, 25).forEach(say);
  say("--- crashes ---");
  say(adb("logcat -d").split("\n").filter((l) => /FATAL|lowmemorykiller.*linguatube|Killing .*linguatube|OutOfMemory|AndroidRuntime|NoSuchMethodError|UnsatisfiedLink|OrtException/i.test(l)).slice(-30).join("\n"));
  await device.close();
  process.exit(0);
})().catch((e) => { say("CRASH " + e.stack); process.exit(0); });
