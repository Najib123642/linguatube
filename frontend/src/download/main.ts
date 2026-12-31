/** The download page (/download): the app for Android, iPhone and computer. Plain DOM, no React. */
import "@fontsource-variable/figtree/wght.css";
import "@fontsource-variable/estedad/wght.css";
import "./page.css";
import { APK_URL } from "../app";

type Device = "android" | "iphone" | "computer";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Opened from the icon this page just installed (nothing led here): go to the app itself.
// Reached by a link inside the installed app, the page must stay.
const installed = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
if (installed && !document.referrer) window.location.replace("/");

const en = localStorage.getItem("linguatube_lang") === "en";
if (en) {
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
  document.title = "Download LinguaTube";
}

const T = en
  ? {
      tag: "Videos and films with English and Persian subtitles",
      tabs: "Your device",
      computer: "Computer",
      web: "Use it in the browser, without installing",
      android: { button: "Download the Android app", meta: "APK file, free, Android 8 or newer", steps: ["Tap the download button and wait until it finishes.", "Open the file. If the phone asks, allow installing.", "Tap “Install”."] },
      iphone: { button: "Add to Home Screen", meta: "Free, no App Store", steps: ["Open this page in Safari.", "Tap the Share button (on new iOS, tap ⋯ first).", "Choose “Add to Home Screen”."] },
      pc: { button: "Install on this computer", meta: "Free, with Chrome or Edge", steps: ["Press the install button.", "In the window that opens, choose “Install”.", "The app now opens from the computer's menu."] },
      iphoneNote: "iPhone does not let a button do this: follow the three steps.",
      pcNote: "No window? Use the install icon next to the address in Chrome or Edge. It may also be installed already.",
      done: "Installed.",
    }
  : {
      tag: "ویدیو و فیلم با زیرنویس انگلیسی و فارسی",
      tabs: "دستگاه شما",
      computer: "کمپیوتر",
      web: "بدون نصب، در مرورگر استفاده کنید",
      android: { button: "دانلود اپ Android", meta: "فایل APK ، رایگان ، Android 8 به بالا", steps: ["دکمهٔ دانلود را بزنید و منتظر بمانید تا تمام شود.", "فایل را باز کنید. اگر مبایل اجازه خواست، اجازهٔ نصب را روشن کنید.", "«Install» را بزنید."] },
      iphone: { button: "افزودن به صفحهٔ اصلی", meta: "رایگان ، بدون App Store", steps: ["این صفحه را در Safari باز کنید.", "دکمهٔ Share را بزنید (در iOS جدید، اول ⋯).", "«Add to Home Screen» را انتخاب کنید."] },
      pc: { button: "نصب روی کمپیوتر", meta: "رایگان ، با Chrome یا Edge", steps: ["دکمهٔ نصب را بزنید.", "در پنجرهٔ باز شده «Install» را انتخاب کنید.", "اپ از منوی کمپیوتر باز می‌شود."] },
      iphoneNote: "در iPhone این کار با دکمه نمی‌شود: سه قدم زیر را انجام دهید.",
      pcNote: "پنجره باز نشد؟ در Chrome یا Edge آیکون نصبِ کنار آدرس را بزنید. شاید هم از قبل نصب است.",
      done: "نصب شد.",
    };

const ICON_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
const ICON_PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
const NUM = en ? ["1", "2", "3"] : ["۱", "۲", "۳"];

const agent = navigator.userAgent;
const mine: Device = /Android/i.test(agent)
  ? "android"
  : /iPhone|iPad|iPod/i.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)
    ? "iphone"
    : "computer";

let offer: InstallEvent | null = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  offer = e as InstallEvent;
});
if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});

const page = document.getElementById("page")!;
page.innerHTML = `
  <header class="head">
    <img src="/icon-192.png" alt="" />
    <div><h1>LinguaTube</h1><p>${T.tag}</p></div>
  </header>
  <div class="demo" aria-hidden="true">
    <p class="en"><b>A little river</b> <i>runs</i> between the hills</p>
    <p class="fa">رود کوچکی میان تپه‌ها جاری است</p>
  </div>
  <div class="seg" role="tablist" aria-label="${T.tabs}">
    <button type="button" role="tab" data-d="android">Android</button>
    <button type="button" role="tab" data-d="iphone">iPhone</button>
    <button type="button" role="tab" data-d="computer">${T.computer}</button>
  </div>
  <section class="card" role="tabpanel"></section>
  <a class="web" href="/">${T.web}</a>`;

const card = page.querySelector<HTMLElement>(".card")!;
const tabs = [...page.querySelectorAll<HTMLButtonElement>("[data-d]")];

function show(device: Device) {
  tabs.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.d === device)));
  const d = device === "android" ? T.android : device === "iphone" ? T.iphone : T.pc;
  const button =
    device === "android"
      ? `<a class="btn" href="${APK_URL}">${ICON_DOWN}<span>${d.button}</span></a>`
      : `<button type="button" class="btn">${device === "iphone" ? ICON_PLUS : ICON_DOWN}<span>${d.button}</span></button>`;
  card.innerHTML = `${button}<p class="meta">${d.meta}</p><p class="note" role="status"></p>
    <ol>${d.steps.map((s, i) => `<li><em>${NUM[i]}</em><span>${s}</span></li>`).join("")}</ol>`;
  card.querySelector("button.btn")?.addEventListener("click", () => void press(device));
}

async function press(device: Device) {
  const note = card.querySelector<HTMLElement>(".note")!;
  if (device === "computer" && offer) {
    const event = offer;
    offer = null;
    await event.prompt();
    if ((await event.userChoice).outcome === "accepted") note.textContent = T.done;
    return;
  }
  note.textContent = device === "iphone" ? T.iphoneNote : T.pcNote;
  const steps = card.querySelector("ol")!;
  steps.classList.add("look");
  steps.scrollIntoView({ block: "nearest", behavior: "smooth" });
  setTimeout(() => steps.classList.remove("look"), 1600);
}

tabs.forEach((b) => b.addEventListener("click", () => show(b.dataset.d as Device)));
show(mine);
