/** Languages the multilingual speech model can write down, and the codes video files use for their audio tracks. */
export interface SpeechLang {
  code: string; // ISO 639-1, what Whisper expects
  native: string;
  en: string;
  tags: string[]; // codes found in video files
}

export const SPEECH_LANGS: SpeechLang[] = [
  { code: "en", native: "English", en: "English", tags: ["en", "eng"] },
  { code: "fa", native: "فارسی / دری", en: "Persian / Dari", tags: ["fa", "fas", "per", "pes", "prs"] },
  { code: "ps", native: "پښتو", en: "Pashto", tags: ["ps", "pus", "pbt", "pbu"] },
  { code: "ar", native: "العربية", en: "Arabic", tags: ["ar", "ara"] },
  { code: "ur", native: "اردو", en: "Urdu", tags: ["ur", "urd"] },
  { code: "hi", native: "हिन्दी", en: "Hindi", tags: ["hi", "hin"] },
  { code: "tr", native: "Türkçe", en: "Turkish", tags: ["tr", "tur"] },
  { code: "uz", native: "Oʻzbekcha", en: "Uzbek", tags: ["uz", "uzb", "uzn"] },
  { code: "ru", native: "Русский", en: "Russian", tags: ["ru", "rus"] },
  { code: "zh", native: "中文", en: "Chinese", tags: ["zh", "zho", "chi", "cmn", "yue"] },
  { code: "fr", native: "Français", en: "French", tags: ["fr", "fra", "fre"] },
  { code: "de", native: "Deutsch", en: "German", tags: ["de", "deu", "ger"] },
  { code: "es", native: "Español", en: "Spanish", tags: ["es", "spa"] },
  { code: "it", native: "Italiano", en: "Italian", tags: ["it", "ita"] },
  { code: "pt", native: "Português", en: "Portuguese", tags: ["pt", "por"] },
  { code: "ja", native: "日本語", en: "Japanese", tags: ["ja", "jpn"] },
  { code: "ko", native: "한국어", en: "Korean", tags: ["ko", "kor"] },
];

export const RTL_SPEECH = new Set(["fa", "ar", "ps", "ur"]);

/** "per" -> "fa"; "" when the file does not say or it is a language we do not know. */
export function langOfTag(tag: string): string {
  const t = tag.toLowerCase();
  return SPEECH_LANGS.find((l) => l.tags.includes(t))?.code ?? "";
}

export function langName(code: string): string {
  return SPEECH_LANGS.find((l) => l.code === code)?.native ?? code;
}

/** Which audio stream to listen to for subtitles in `lang`: the tagged one, else null (ask). */
export function trackForLang(tracks: { index: number; lang: string; title: string }[], lang: string): number | null {
  const byTag = tracks.find((t) => langOfTag(t.lang) === lang);
  if (byTag) return byTag.index;
  const l = SPEECH_LANGS.find((x) => x.code === lang);
  const byTitle = l && tracks.find((t) => t.title.toLowerCase().includes(l.en.split(" ")[0].toLowerCase()) || t.title.includes(l.native.split(" ")[0]));
  return byTitle ? byTitle.index : null;
}
