import type { TranscriptItem, TranslationResult } from "./types";
import { fromJson3 } from "./subtitles";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

/* ──────────────────────────────────────────────
   YouTube transcript (best effort, via our own /api/timedtext)
   ────────────────────────────────────────────── */

export type TranscriptErrorCode =
  | "blocked"
  | "no_captions"
  | "unavailable"
  | "network"
  | "bad_id";

export class TranscriptError extends Error {
  code: TranscriptErrorCode;
  constructor(code: TranscriptErrorCode) {
    super(code);
    this.code = code;
  }
}

export async function fetchTranscript(videoId: string): Promise<TranscriptItem[]> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/timedtext?v=${encodeURIComponent(videoId)}&lang=en`, {
      signal: AbortSignal.timeout(25000),
    });
  } catch {
    throw new TranscriptError("network");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new TranscriptError((body.code as TranscriptErrorCode) || "blocked");
  }

  const data = await res.json().catch(() => null);
  const items = data?.events ? fromJson3(data.events) : [];
  if (items.length === 0) throw new TranscriptError("no_captions");
  return items;
}

/* ──────────────────────────────────────────────
   Translation
   ────────────────────────────────────────────── */

const translationCache = new Map<string, TranslationResult>();

let lastRequestTime = 0;
const MIN_INTERVAL = 600;

async function waitForRateLimit(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < MIN_INTERVAL) {
    await new Promise((resolve) => setTimeout(resolve, MIN_INTERVAL - elapsed));
  }
  lastRequestTime = Date.now();
}

export async function translateWord(
  text: string,
  targetLang: string = "fa"
): Promise<TranslationResult> {
  const normalized = text.toLowerCase().trim();
  const key = `${normalized}:${targetLang}`;

  const cached = translationCache.get(key);
  if (cached) return cached;

  await waitForRateLimit();

  const res = await fetch(`${API_BASE}/translate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: normalized, targetLang }),
  });

  if (!res.ok) {
    throw new Error("Translation failed");
  }

  const result: TranslationResult = await res.json();
  translationCache.set(key, result);
  return result;
}

export async function translateLines(lines: string[], targetLang: string): Promise<string[]> {
  const res = await fetch(`${API_BASE}/translate-batch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lines, targetLang }),
    signal: AbortSignal.timeout(40000),
  });
  if (!res.ok) throw new Error("Translation failed");
  const data = await res.json();
  return data.translations as string[];
}

const sentenceCache = new Map<string, string>();

/** Translate one sentence on demand (cached). */
export async function translateSentence(text: string, targetLang: string): Promise<string> {
  const key = `${targetLang}:${text}`;
  const hit = sentenceCache.get(key);
  if (hit) return hit;
  const [translated] = await translateLines([text], targetLang);
  if (!translated) throw new Error("Translation failed");
  sentenceCache.set(key, translated);
  return translated;
}

/* ──────────────────────────────────────────────
   Dictionary definition (English, free)
   ────────────────────────────────────────────── */

export interface Definition { pos: string; definition: string; example: string }
const defCache = new Map<string, Definition[]>();

export async function fetchDefinition(word: string): Promise<Definition[]> {
  const key = word.toLowerCase();
  const hit = defCache.get(key);
  if (hit) return hit;
  const res = await fetch(`${API_BASE}/define?word=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error("no definition");
  const data = await res.json();
  const list = (data.meanings || []) as Definition[];
  if (list.length === 0) throw new Error("no definition");
  defCache.set(key, list);
  return list;
}
