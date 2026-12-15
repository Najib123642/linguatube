export interface TranscriptItem {
  text: string;
  start: number;
  duration: number;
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
  { code: "ar", labelEn: "Arabic", labelNative: "العربية" },
  { code: "ru", labelEn: "Russian", labelNative: "Русский" },
  { code: "tr", labelEn: "Turkish", labelNative: "Türkçe" },
  { code: "fr", labelEn: "French", labelNative: "Français" },
  { code: "es", labelEn: "Spanish", labelNative: "Español" },
  { code: "zh", labelEn: "Chinese", labelNative: "中文" },
  { code: "hi", labelEn: "Hindi", labelNative: "हिन्दी" },
];
