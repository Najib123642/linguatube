/**
 * One way to hear a piece of sound (at most 30 s), whoever does the work: in the Android app the native
 * engine (Whisper.java, several cores), on the website the speech worker.
 */
import type { TranscriptItem } from "./types";
import { cleanItems } from "./asrClean";
import { APP, Native } from "./native";
import type { StoredFiles } from "./models";
import { SAMPLE_RATE } from "./whisper";

export interface Heard {
  items: TranscriptItem[];
  /** The language it was written in (multilingual models). */
  lang?: string;
  /** How sure the detection was. */
  prob?: number;
}

export interface HearOptions {
  language?: string;
  /** No `language`: choose among these. */
  detect?: string[];
  /** Used when the detection is unsure. */
  fallback?: string;
}

export interface Engine {
  hear(audio: Float32Array, offset: number, options?: HearOptions): Promise<Heard>;
  close(): void;
}

export async function openEngine(model: string, files?: StoredFiles, onDownload: (percent: number) => void = () => {}): Promise<Engine> {
  if (APP) {
    try {
      await Native.asrRun({ model, audio: "" });
      return nativeEngine(model);
    } catch (e) {
      // e.g. a model an old version left in the web view's cache: the page's own engine can read that
      console.warn("native speech engine:", e);
    }
  }
  return webEngine(model, files, onDownload);
}

/* ── the app ── */

function pcm16(audio: Float32Array): string {
  const ints = new Int16Array(audio.length);
  for (let i = 0; i < audio.length; i++) ints[i] = Math.max(-32768, Math.min(32767, Math.round(audio[i] * 32768)));
  const raw = new Uint8Array(ints.buffer);
  let text = "";
  for (let i = 0; i < raw.length; i += 0x8000) text += String.fromCharCode(...raw.subarray(i, i + 0x8000));
  return btoa(text);
}

function nativeEngine(model: string): Engine {
  return {
    async hear(audio, offset, options = {}) {
      const got = await Native.asrRun({
        model,
        audio: pcm16(audio),
        language: options.language,
        candidates: options.detect,
        fallback: options.fallback,
      });
      const items = got.lines
        .map((l) => ({ text: l.text.replace(/\s+/g, " ").trim(), start: offset + l.start, duration: Math.max(0.5, l.end - l.start) }))
        .filter((x) => x.text && !/^\[.*\]$|^\(.*\)$/.test(x.text)); // drop [MUSIC], (applause) …
      return { items: cleanItems(items, audio, offset), lang: got.lang, prob: got.prob };
    },
    close() {
      void Native.asrRelease().catch(() => {});
    },
  };
}

/* ── the website ── */

function webEngine(model: string, files: StoredFiles | undefined, onDownload: (percent: number) => void): Promise<Engine> {
  const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  const waiting = new Map<number, { resolve: (v: Heard) => void; reject: (e: Error) => void }>();
  let seq = 0;
  let dead = "";
  let silent = 0; // how long a busy worker has said nothing, in 5 s steps

  const die = (message: string) => {
    if (dead) return;
    dead = message;
    worker.terminate();
    clearInterval(watch);
    for (const w of waiting.values()) w.reject(new Error(message));
    waiting.clear();
    failLoad(new Error(message));
  };
  // A worker that runs out of memory can stop answering without any error: do not wait for ever.
  // Counted in timer steps, so time the phone spent asleep does not count.
  let loading = true;
  const watch = setInterval(() => {
    if ((loading || waiting.size) && ++silent >= 96) die("worker-crash"); // 8 minutes without a word
  }, 5000);

  let failLoad: (e: Error) => void = () => {};
  const engine: Engine = {
    hear(audio, offset, options = {}) {
      return new Promise((resolve, reject) => {
        if (dead) return reject(new Error(dead));
        const id = ++seq;
        silent = 0;
        waiting.set(id, { resolve, reject });
        const copy = audio.slice();
        worker.postMessage({ type: "chunk", id, audio: copy, offset, ...options }, [copy.buffer]);
      });
    },
    close() {
      die("closed");
    },
  };

  return new Promise<Engine>((resolve, reject) => {
    failLoad = reject;
    worker.onmessage = (e: MessageEvent) => {
      const msg = e.data;
      silent = 0;
      if (msg.type === "download") onDownload(msg.progress);
      else if (msg.type === "ready") {
        loading = false;
        resolve(engine);
      } else if (msg.type === "chunk-done") {
        const w = waiting.get(msg.id);
        waiting.delete(msg.id);
        w?.resolve({ items: msg.items, lang: msg.lang, prob: msg.prob });
      } else if (msg.type === "error") die(String(msg.message || "model"));
    };
    // a worker that dies without a message has almost always run out of memory
    worker.onerror = (e) => die(e.message || "worker-crash");
    worker.postMessage({ type: "load", model, files });
  });
}

/* ── cutting the sound into pieces ── */

/** Where to end a piece of at most `max` seconds: the quietest moment in its last `lookback` seconds. */
export function pauseCut(audio: Float32Array, max: number, lookback = 6): number {
  const end = Math.min(audio.length, Math.floor(max * SAMPLE_RATE));
  if (audio.length <= end) return audio.length;
  const win = Math.floor(SAMPLE_RATE * 0.3);
  let best = Infinity;
  let at = end;
  for (let s = Math.max(0, end - Math.floor(lookback * SAMPLE_RATE)); s + win <= end; s += win / 3) {
    let sum = 0;
    for (let i = s; i < s + win; i++) sum += audio[i] * audio[i];
    if (sum <= best) {
      best = sum;
      at = s + Math.floor(win / 2);
    }
  }
  return at;
}

/**
 * For two languages: end the piece at the first clear pause after `min` seconds (people change language
 * between sentences), so that one piece is one language. Without such a pause, like pauseCut.
 */
export function sentenceCut(audio: Float32Array, min: number, max: number): number {
  const end = Math.min(audio.length, Math.floor(max * SAMPLE_RATE));
  const win = Math.floor(SAMPLE_RATE * 0.05);
  const levels: number[] = [];
  for (let s = 0; s + win <= end; s += win) {
    let sum = 0;
    for (let i = s; i < s + win; i++) sum += audio[i] * audio[i];
    levels.push(Math.sqrt(sum / win));
  }
  // quiet compared with the voice here (there may be music or noise behind it)
  const loud = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.8)] ?? 0;
  const quiet = Math.max(0.004, loud * 0.12);
  const need = 7; // 0.35 s
  let run = 0;
  for (let i = Math.floor((min * SAMPLE_RATE) / win) - need; i < levels.length; i++) {
    if (i < 0) continue;
    run = levels[i] < quiet ? run + 1 : 0;
    if (run >= need) return (i - 2) * win;
  }
  return pauseCut(audio, max);
}

/** Nothing in it to write down: the model would only invent words, and take its time doing it. */
export function isSilent(audio: Float32Array): boolean {
  const win = SAMPLE_RATE / 2;
  for (let s = 0; s < audio.length; s += win) {
    const e = Math.min(audio.length, s + win);
    let sum = 0;
    for (let i = s; i < e; i++) sum += audio[i] * audio[i];
    if (Math.sqrt(sum / (e - s)) >= 0.004) return false;
  }
  return true;
}
