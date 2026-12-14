import { useEffect, useState } from "react";
import type { TranscriptItem } from "./types";
import { translateLines } from "./api";

const BATCH = 30;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Translates every subtitle line in the background, in batches, and caches the result. */
export function useLineTranslations(
  videoId: string | null,
  transcript: TranscriptItem[],
  lang: string,
  enabled: boolean,
): string[] {
  const [translations, setTranslations] = useState<string[]>([]);

  useEffect(() => {
    if (!enabled || !videoId || transcript.length === 0) {
      setTranslations([]);
      return;
    }

    const key = `linguatube_ltr_${videoId}_${lang}_${transcript.length}`;
    try {
      const raw = localStorage.getItem(key);
      const cached = raw ? JSON.parse(raw) : null;
      if (Array.isArray(cached) && cached.length === transcript.length) {
        setTranslations(cached);
        return;
      }
    } catch {
      /* ignore */
    }

    let cancelled = false;
    const out: string[] = new Array(transcript.length).fill("");
    setTranslations(out.slice());

    (async () => {
      for (let i = 0; i < transcript.length; i += BATCH) {
        const lines = transcript.slice(i, i + BATCH).map((x) => x.text);
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await translateLines(lines, lang);
            if (cancelled) return;
            res.forEach((r, j) => (out[i + j] = r));
            setTranslations(out.slice());
            break;
          } catch {
            if (cancelled) return;
            await wait(1500);
          }
        }
      }
      if (!cancelled && out.every(Boolean)) {
        try {
          localStorage.setItem(key, JSON.stringify(out));
        } catch {
          /* storage full */
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [videoId, transcript, lang, enabled]);

  return translations;
}
