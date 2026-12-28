/** Free, on-device pronunciation through the browser's speech engine. */
export const ttsSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

export function speak(text: string, rate = 0.9, lang = "en", onEnd?: () => void) {
  if (!ttsSupported() || !text.trim()) return;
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
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
}
