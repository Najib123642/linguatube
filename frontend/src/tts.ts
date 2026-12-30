/** Free, on-device pronunciation through the browser's speech engine. */
import { APP, Native } from "./native";

// Android's web view has no speech engine of its own: the app speaks through the phone's
export const ttsSupported = () => APP || (typeof window !== "undefined" && "speechSynthesis" in window);

export function speak(text: string, rate = 0.9, lang = "en", onEnd?: () => void) {
  if (!ttsSupported() || !text.trim()) return;
  if (APP) {
    void Native.speak({ text, lang: lang === "en" ? "en-US" : lang, rate }).catch(() => {}).finally(() => onEnd?.());
    return;
  }
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "en" ? "en-US" : lang;
    u.rate = rate;
    if (onEnd) u.onend = onEnd;
    const voice = synth.getVoices().find((v) => new RegExp(`^${lang}([-_]|$)`, "i").test(v.lang));
    if (voice) u.voice = voice;
    synth.speak(u);
  } catch {
    /* ignore */
  }
}

export function stopSpeaking() {
  if (APP) return void Native.stopSpeaking().catch(() => {});
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
}
