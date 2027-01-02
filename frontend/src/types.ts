export interface TranscriptItem {
  text: string;
  start: number;
  duration: number;
  /** Set when the language was detected (automatic and two-language subtitles). */
  lang?: string;
}

export interface WordInfo {
  word: string;
  start: number;
  end: number;
  lineIndex: number;
  wordIndex: number;
}

export interface TranslationResult {
  original: string;
  translated: string;
  pronunciation: string | null;
  /** True when the answer came from the built-in offline dictionary. */
  offline?: boolean;
}

export interface Bookmark {
  word: string;
  translation: string;
  targetLang: string;
  videoId: string;
  videoTime: number;
  timestamp: number;
  sentence?: string;
  sentenceTranslation?: string;
  note?: string;
}

export type Theme = "dark" | "light";
export type UILang = "en" | "fa";

export interface QuizQuestion {
  word: string;
  correctAnswer: string;
  options: string[];
  targetLang: string;
}

export type TranslationLang = { code: string; labelEn: string; labelNative: string };

export const TRANSLATION_LANGS: TranslationLang[] = [
  { code: "fa", labelEn: "Farsi", labelNative: "فارسی" },
  { code: "en", labelEn: "English", labelNative: "English" },
  { code: "ar", labelEn: "Arabic", labelNative: "العربية" },
  { code: "ru", labelEn: "Russian", labelNative: "Русский" },
  { code: "tr", labelEn: "Turkish", labelNative: "Türkçe" },
  { code: "fr", labelEn: "French", labelNative: "Français" },
  { code: "es", labelEn: "Spanish", labelNative: "Español" },
  { code: "zh", labelEn: "Chinese", labelNative: "中文" },
  { code: "hi", labelEn: "Hindi", labelNative: "हिन्दी" },
  { code: "ps", labelEn: "Pashto", labelNative: "پښتو" },
  { code: "ur", labelEn: "Urdu", labelNative: "اردو" },
  { code: "uz", labelEn: "Uzbek", labelNative: "Oʻzbekcha" },
  { code: "de", labelEn: "German", labelNative: "Deutsch" },
  { code: "pt", labelEn: "Portuguese", labelNative: "Português" },
  { code: "it", labelEn: "Italian", labelNative: "Italiano" },
  { code: "ja", labelEn: "Japanese", labelNative: "日本語" },
  { code: "ko", labelEn: "Korean", labelNative: "한국어" },
];

export const RTL_LANGS = new Set(["fa", "ar", "ps", "ur"]);
