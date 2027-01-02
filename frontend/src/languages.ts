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

/** Two choices next to the languages: find out which one is spoken, or write two in one video. */
export const AUTO = "auto";
export const MIX = "mix";
export const detects = (lang: string) => lang === AUTO || lang === MIX;

export const SPEECH_CODES = SPEECH_LANGS.map((l) => l.code);

/** The language most lines are written in, when it was detected. */
export function mainLang(lines: { lang?: string }[]): string | undefined {
  const count = new Map<string, number>();
  for (const l of lines) if (l.lang) count.set(l.lang, (count.get(l.lang) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Languages of a video's lines, as they first appear: the first keeps the usual colour. */
export function toneOrder(lines: { lang?: string }[]): string[] {
  return [...new Set(lines.map((l) => l.lang).filter((x): x is string => !!x))];
}
export const tone = (order: string[], lang?: string): string => {
  const i = lang ? order.indexOf(lang) : -1;
  return i > 0 ? ` t${Math.min(i, 2)}` : "";
};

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
