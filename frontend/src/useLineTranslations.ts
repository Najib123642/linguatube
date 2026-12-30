import { useEffect, useRef, useState } from "react";
import type { TranscriptItem } from "./types";
import { translateLines } from "./api";

const BATCH = 30;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Pause before another round; with no internet, until it is back. */
const waitOnline = (ms: number) =>
  navigator.onLine ? wait(ms) : new Promise((r) => window.addEventListener("online", r, { once: true }));

/** Cached translations are stored per video and language; the key ends with the number of lines they cover. */
function readCached(prefix: string, n: number): string[] {
  let best: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const len = Number(k.slice(prefix.length));
      if (!Number.isFinite(len) || len > n || len <= best.length) continue;
      const arr = JSON.parse(localStorage.getItem(k) || "null");
      if (Array.isArray(arr) && arr.length === len) best = arr;
    }
  } catch {
    /* ignore */
  }
  return best;
}

function writeCached(prefix: string, out: string[]) {
  try {
    const old: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) old.push(k);
    }
    localStorage.setItem(prefix + out.length, JSON.stringify(out));
    old.forEach((k) => k !== prefix + out.length && localStorage.removeItem(k)); // keep only the newest
  } catch {
    /* storage full */
  }
}

/**
 * Translates every subtitle line in the background, in batches, and caches the result.
 * While subtitles are still growing (long movies) only the NEW lines are translated.
 * Line edits clear the cache first (see removeLineTranslations), so stale text is never reused.
 */
export function useLineTranslations(
  videoId: string | null,
  transcript: TranscriptItem[],
  lang: string,
  enabled: boolean,
): string[] {
  const [translations, setTranslations] = useState<string[]>([]);
  const memo = useRef<{ key: string; texts: string[]; out: string[] }>({ key: "", texts: [], out: [] });

  useEffect(() => {
    if (!enabled || !videoId || transcript.length === 0) {
      setTranslations([]);
      return;
    }

    const n = transcript.length;
    const prefix = `linguatube_ltr_${videoId}_${lang}_`;
    // start from what is already known: this run's memory (only lines whose text did not change), or the cache
    const m = memo.current;
    const cached = readCached(prefix, n);
    const out: string[] = new Array(n).fill("");
    for (let i = 0; i < n; i++) {
      const same = m.key === prefix && m.texts[i] === transcript[i].text && m.out[i];
      out[i] = same ? m.out[i] : cached[i] || "";
    }
    memo.current = { key: prefix, texts: transcript.map((x) => x.text), out };
    setTranslations(out.slice());
    if (out.every(Boolean)) return;

    let cancelled = false;
    (async () => {
      // a weak connection or a busy translator leaves some lines empty: ask for those again, a few rounds
      for (let round = 0; round < 6 && !cancelled; round++) {
        if (round) await waitOnline(Math.min(2000 * 2 ** (round - 1), 30000));
        const todo: number[] = [];
        for (let i = 0; i < n; i++) if (!out[i] && transcript[i].text.trim()) todo.push(i);
        if (!todo.length) break;
        for (let b = 0; b < todo.length && !cancelled; b += BATCH) {
          const idx = todo.slice(b, b + BATCH);
          try {
            const res = await translateLines(idx.map((i) => transcript[i].text), lang);
            if (cancelled) return;
            res.forEach((r, j) => (out[idx[j]] = r));
            setTranslations(out.slice());
          } catch {
            await wait(1500);
          }
        }
      }
      if (!cancelled && out.every(Boolean)) writeCached(prefix, out);
    })();

    return () => {
      cancelled = true;
    };
  }, [videoId, transcript, lang, enabled]);

  return translations;
}
