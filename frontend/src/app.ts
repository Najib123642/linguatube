/** Build flags for the Android app. No imports here: the speech worker uses this too. */
export const APP = import.meta.env.VITE_ANDROID === "1";

/** The app has no server of its own: translation and captions come from the website's API. */
export const APP_API = "https://linguatube-kx24.vercel.app/api";

/** The speech model packed inside the app, so subtitles work right after installing, offline. */
export const BUNDLED_MODEL = "Xenova/whisper-tiny.en";

/** Goes up only when the Java side changes: an older app then needs the whole new APK, not a small update. */
export const NATIVE_LEVEL = 1;

/** Which build this is, and where the app looks for a newer one (both set by the GitHub build). */
export const BUILD = Number(import.meta.env.VITE_BUILD ?? 0);
export const UPDATE_URL: string =
  import.meta.env.VITE_UPDATE_URL ??
  `https://github.com/Najib123642/linguatube/releases/download/${import.meta.env.VITE_CHANNEL ?? "app"}/update.json`;
export const APK_URL = "https://github.com/Najib123642/linguatube/releases/download/app/LinguaTube.apk";
