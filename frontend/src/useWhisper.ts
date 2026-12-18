import { useCallback, useEffect, useRef, useState } from "react";
import type { TranscriptItem } from "./types";
import type { AudioSource } from "./audio/ffmpegExtract";

export type WhisperPhase = "idle" | "decoding" | "downloading" | "transcribing" | "error";

export interface WhisperState {
  phase: WhisperPhase;
  progress: number; // 0..1 for the current phase
  error: string | null; // "decode" | "no-audio" | "model"
  /** Seconds left, once enough audio has been processed to estimate it. */
  etaSeconds: number | null;
  /** True while the audio engine (ffmpeg) is loading. */
  engine: boolean;
}

const IDLE: WhisperState = { phase: "idle", progress: 0, error: null, etaSeconds: null, engine: false };

const SAMPLE_RATE = 16000;
/** Smaller files are decoded by the browser itself (fast, no extra download). */
const SMALL_BYTES = 60 * 1024 * 1024;

export type WhisperQuality = "fast" | "accurate";
const MODELS: Record<WhisperQuality, string> = {
  fast: "Xenova/whisper-tiny.en",
  accurate: "Xenova/whisper-base.en",
};

/** Phones default to the small model; it is much faster on mobile CPUs. */
export function defaultQuality(): WhisperQuality {
  try {
    return window.matchMedia("(pointer: coarse)").matches ? "fast" : "accurate";
  } catch {
    return "accurate";
  }
}

/** Decode the audio track of a small file to 16 kHz mono Float32 with the browser's own decoder. */
async function decodeAudio(file: File): Promise<Float32Array> {
  const Ctx: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new Ctx({ sampleRate: SAMPLE_RATE });
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    if (buf.numberOfChannels === 1) return buf.getChannelData(0).slice();
    const mono = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < buf.length; i++) mono[i] += data[i] / buf.numberOfChannels;
    }
    return mono;
  } finally {
    ctx.close().catch(() => {});
  }
}

function memorySource(audio: Float32Array): AudioSource {
  return {
    duration: audio.length / SAMPLE_RATE,
    chunkLen: 120,
    dispose() {},
    async get(start, len) {
      return audio.slice(Math.floor(start * SAMPLE_RATE), Math.floor((start + len) * SAMPLE_RATE));
    },
  };
}

export interface StartOptions {
  quality?: WhisperQuality;
  /** Continue a run that was stopped: keep `items` and start again at `from` seconds. */
  resume?: { items: TranscriptItem[]; from: number };
}

/**
 * Speech-to-text on the device, one slice at a time. After every slice `onPartial` is called with
 * everything found so far, so long movies can be read (and saved) while they are still being processed.
 */
export function useWhisper(
  onDone: (items: TranscriptItem[]) => void,
  onPartial?: (items: TranscriptItem[], doneUntil: number, total: number) => void,
) {
  const [state, setState] = useState<WhisperState>(IDLE);
  const workerRef = useRef<Worker | null>(null);
  const sourceRef = useRef<AudioSource | null>(null);
  const runRef = useRef(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const onPartialRef = useRef(onPartial);
  onPartialRef.current = onPartial;
  const lockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Keep the screen on while working; phones pause background tabs.
  const acquireLock = useCallback(async () => {
    try {
      lockRef.current?.release().catch(() => {});
      lockRef.current = (await (navigator as any).wakeLock?.request("screen")) ?? null;
    } catch {
      lockRef.current = null;
    }
  }, []);
  const releaseLock = useCallback(() => {
    lockRef.current?.release().catch(() => {});
    lockRef.current = null;
  }, []);

  const teardown = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
    sourceRef.current?.dispose();
    sourceRef.current = null;
    releaseLock();
  }, [releaseLock]);

  const cancel = useCallback(() => {
    runRef.current++;
    teardown();
    setState(IDLE);
  }, [teardown]);

  useEffect(
    () => () => {
      runRef.current++;
      teardown();
    },
    [teardown],
  );

  // The screen lock is released when the tab is hidden; take it again when it comes back.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && workerRef.current) void acquireLock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [acquireLock]);

  const start = useCallback(
    async (file: File, opts: StartOptions = {}) => {
      const quality = opts.quality ?? defaultQuality();
      runRef.current++;
      const run = runRef.current;
      const alive = () => runRef.current === run;
      teardown();

      setState({ ...IDLE, phase: "decoding" });
      await acquireLock();
      if (!alive()) return;

      // ── model worker (starts downloading right away, while the audio is being prepared) ──
      const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
      workerRef.current = worker;
      let modelReady = false;
      let seq = 0;
      const waiters = new Map<number, { resolve: (v: TranscriptItem[]) => void; reject: (e: Error) => void }>();
      const failAll = () => {
        for (const w of waiters.values()) w.reject(new Error("model"));
        waiters.clear();
      };
      let failed = false;
      worker.onmessage = (e: MessageEvent) => {
        const msg = e.data;
        if (msg.type === "download") {
          if (!modelReady) setState((s) => (s.phase === "error" ? s : { ...s, phase: "downloading", progress: msg.progress / 100 }));
        } else if (msg.type === "ready") {
          modelReady = true;
          setState((s) => (s.phase === "downloading" ? { ...s, phase: "transcribing", progress: 0 } : s));
        } else if (msg.type === "chunk-done") {
          const w = waiters.get(msg.id);
          waiters.delete(msg.id);
          w?.resolve(msg.items as TranscriptItem[]);
        } else if (msg.type === "error") {
          failed = true;
          failAll();
        }
      };
      worker.onerror = () => {
        failed = true;
        failAll();
      };
      worker.postMessage({ type: "load", model: MODELS[quality] });

      const transcribe = (audio: Float32Array, offset: number) =>
        new Promise<TranscriptItem[]>((resolve, reject) => {
          if (failed) return reject(new Error("model"));
          const id = ++seq;
          waiters.set(id, { resolve, reject });
          worker.postMessage({ type: "chunk", id, audio, offset }, [audio.buffer]);
        });

      try {
        // ── audio source: browser decoder for small files, ffmpeg.wasm for everything else ──
        let source: AudioSource | null = null;
        if (file.size <= SMALL_BYTES) {
          try {
            source = memorySource(await decodeAudio(file));
          } catch {
            source = null; // e.g. mkv or AC3 audio: fall through to ffmpeg
          }
        }
        if (!alive()) return;
        if (!source) {
          setState((s) => ({ ...s, engine: true }));
          const { openFfmpegSource } = await import("./audio/ffmpegExtract");
          source = await openFfmpegSource(file, () => alive() && setState((s) => ({ ...s, engine: false })));
        }
        if (!alive()) {
          source.dispose();
          return;
        }
        sourceRef.current = source;

        const total = source.duration;
        const len = source.chunkLen;
        const items: TranscriptItem[] = [...(opts.resume?.items ?? [])];
        let from = opts.resume?.from ?? 0;
        const startFrom = from;
        const t0 = performance.now();

        let next: Promise<Float32Array> = source.get(from, len);
        for (;;) {
          const pcm = await next;
          if (!alive()) return;
          const got = pcm.length / SAMPLE_RATE;
          if (got < 0.5) break; // nothing left

          const nextFrom = from + len;
          const more = total != null ? nextFrom < total - 0.5 : got >= len - 0.5;
          // extract the next slice while this one is being transcribed
          next = more ? source.get(nextFrom, len) : Promise.resolve(new Float32Array(0));
          next.catch(() => {});

          const fresh = await transcribe(pcm, from);
          if (!alive()) return;
          const last = items[items.length - 1];
          items.push(...(last && fresh[0] && fresh[0].text === last.text && Math.abs(fresh[0].start - last.start) < 2 ? fresh.slice(1) : fresh));

          from = nextFrom;
          const doneTo = total != null ? Math.min(from, total) : from;
          const processed = doneTo - startFrom;
          const elapsed = (performance.now() - t0) / 1000;
          const eta = total != null && processed >= 30 ? (elapsed / processed) * (total - doneTo) : null;
          setState({ phase: "transcribing", progress: total ? Math.min(1, doneTo / total) : 0, error: null, etaSeconds: eta, engine: false });
          onPartialRef.current?.(items.slice(), doneTo, total ?? doneTo);
          if (!more) break;
        }

        if (!alive()) return;
        teardown();
        setState(IDLE);
        onDoneRef.current(items);
      } catch (err) {
        if (!alive()) return;
        const code = err instanceof Error && (err.message === "decode" || err.message === "no-audio") ? err.message : "model";
        teardown();
        setState({ ...IDLE, phase: "error", error: code });
      }
    },
    [acquireLock, teardown],
  );

  return { state, start, cancel };
}
