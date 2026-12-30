/** Small, pure helpers that make on-device speech recognition less error-prone. */
import type { TranscriptItem } from "./types";

const RATE = 16000;
const WIN = RATE * 0.3;

function rms(a: Float32Array, from: number, to: number): number {
  const s = Math.max(0, Math.floor(from));
  const e = Math.min(a.length, Math.floor(to));
  if (e <= s) return 0;
  let sum = 0;
  for (let i = s; i < e; i++) sum += a[i] * a[i];
  return Math.sqrt(sum / (e - s));
}

/**
 * Where to cut a slice so no word is split: the middle of the quietest moment in the last
 * `lookback` seconds. Returns the full length when there is no clear pause there.
 */
export function quietCut(audio: Float32Array, lookback = 6): number {
  const start = Math.floor(audio.length - lookback * RATE);
  if (start < audio.length / 2) return audio.length;
  const average = rms(audio, 0, audio.length);
  let best = Infinity;
  let at = audio.length;
  for (let s = start; s + WIN <= audio.length; s += WIN / 3) {
    const level = rms(audio, s, s + WIN);
    if (level <= best) {
      best = level;
      at = Math.floor(s + WIN / 2);
    }
  }
  return best < average * 0.5 ? at : audio.length;
}

/** "you you you you you" -> "you"; a phrase of up to 6 words repeated 3+ times is kept once. */
export function collapseRepeats(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  const key = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  for (let size = 1; size <= 6; size++) {
    let i = 0;
    while (i + size * 3 <= words.length) {
      const same = (j: number) =>
        j + size <= words.length && words.slice(i, i + size).every((w, k) => key(w) === key(words[j + k]));
      let n = 1;
      while (same(i + n * size)) n++;
      // single words really are said three times ("no no no"), so ask for more there
      if (n >= (size === 1 ? 4 : 3)) words.splice(i + size, (n - 1) * size);
      i++;
    }
  }
  return words.join(" ");
}

/**
 * Removes what Whisper invents: lines over silence, the same line again and again,
 * and repeated words. `audio` is the slice the items came from, starting at `offset` seconds.
 */
export function cleanItems(items: TranscriptItem[], audio: Float32Array, offset: number): TranscriptItem[] {
  const out: TranscriptItem[] = [];
  let sameRun = 0;
  for (const item of items) {
    const text = collapseRepeats(item.text);
    const from = (item.start - offset) * RATE;
    if (rms(audio, from, from + item.duration * RATE) < 0.002) continue;
    const prev = out[out.length - 1];
    sameRun = prev && prev.text.toLowerCase() === text.toLowerCase() ? sameRun + 1 : 0;
    if (sameRun >= 2) continue; // a chorus may repeat once; more than that is a loop
    out.push({ ...item, text });
  }
  return out;
}

/** Long sentences cut into short lines (at a comma or full stop when there is one), each with its share of the time. */
export function splitShort(items: TranscriptItem[], max = 7): TranscriptItem[] {
  return items.flatMap((item) => {
    const words = item.text.split(/\s+/).filter(Boolean);
    if (words.length <= max + 2) return [item];
    const parts: string[] = [];
    for (let i = 0; i < words.length; ) {
      let end = Math.min(words.length, i + max);
      if (words.length - end < 3) end = words.length;
      else for (let j = end; j > i + 2; j--) if (/[.,;:?!،؛؟]$/.test(words[j - 1])) { end = j; break; }
      parts.push(words.slice(i, end).join(" "));
      i = end;
    }
    const all = parts.reduce((n, p) => n + p.length, 0);
    let at = item.start;
    return parts.map((text) => {
      const duration = (item.duration * text.length) / all;
      const line = { ...item, text, start: at, duration };
      at += duration;
      return line;
    });
  });
}
