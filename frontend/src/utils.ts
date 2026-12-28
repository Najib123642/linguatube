import type { TranscriptItem, WordInfo } from "./types";

/**
 * Extract video ID from various YouTube URL formats.
 */
export function extractVideoId(input: string): string | null {
  const trimmed = input.trim();

  // Already a bare ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace("www.", "");

    if (host === "youtube.com" || host === "m.youtube.com") {
      // /watch?v=ID
      const v = url.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

      // /embed/ID or /shorts/ID
      const pathMatch = url.pathname.match(/\/(embed|shorts)\/([a-zA-Z0-9_-]{11})/);
      if (pathMatch) return pathMatch[2];
    }

    if (host === "youtu.be") {
      const id = url.pathname.slice(1);
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) return id;
    }
  } catch {
    // Not a valid URL
  }

  return null;
}

/**
 * Compute per-word timing from a transcript item.
 */
export function computeWordTimings(
  items: TranscriptItem[]
): WordInfo[] {
  const words: WordInfo[] = [];

  items.forEach((item, lineIndex) => {
    const lineWords = item.text.split(/\s+/).filter(Boolean);
    if (lineWords.length === 0) return;

    const timePerWord = item.duration / lineWords.length;

    lineWords.forEach((word, wordIndex) => {
      words.push({
        word,
        start: item.start + wordIndex * timePerWord,
        end: item.start + (wordIndex + 1) * timePerWord,
        lineIndex,
        wordIndex,
      });
    });
  });

  return words;
}

/**
 * Format seconds to mm:ss.
 */
export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * Binary search for the active transcript segment.
 * Returns index or -1 if no match.
 */
export function findActiveSegment(
  transcript: TranscriptItem[],
  currentTime: number,
  offset: number = 0
): number {
  const t = currentTime - offset;
  let lo = 0;
  let hi = transcript.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = transcript[mid];
    if (t < seg.start) {
      hi = mid - 1;
    } else if (t >= seg.start + seg.duration) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return -1;
}

/**
 * Find the active word index within a segment using ratio-based calculation.
 */
export function findActiveWord(
  wordCount: number,
  segStart: number,
  segDuration: number,
  currentTime: number,
  offset: number = 0
): number {
  const t = currentTime - offset;
  if (wordCount === 0 || t < segStart) return -1;
  const elapsed = Math.max(0, t - segStart);
  const ratio = Math.min(elapsed / segDuration, 0.999);
  return Math.floor(ratio * wordCount);
}

/** "1 h 05 min", "12 min", "45 s" */
export function formatEta(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

/** The word without punctuation, in any alphabet (English, Persian, Russian...). */
export const cleanWord = (w: string) => w.replace(/[^\p{L}\p{M}\p{N}_'-]/gu, "").replace(/^['-]+|['-]+$/g, "");
