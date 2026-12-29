/** Build flags for the Android app. No imports here: the speech worker uses this too. */
export const APP = import.meta.env.VITE_ANDROID === "1";

/** The app has no server of its own: translation and captions come from the website's API. */
export const APP_API = "https://linguatube-kx24.vercel.app/api";

/** The speech model packed inside the app, so subtitles work right after installing, offline. */
export const BUNDLED_MODEL = "Xenova/whisper-tiny.en";
