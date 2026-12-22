import type { AudioSource } from "./audio/ffmpegExtract";

export type WhisperPhase = "idle" | "decoding" | "downloading" | "transcribing" | "error";

/** What the UI shows for one video's subtitle job. */
export interface WhisperState {
  phase: WhisperPhase;
  progress: number; // 0..1 for the current phase
  error: string | null; // "decode" | "no-audio" | "model" | "storage" | "empty"
  /** Seconds left, once enough audio has been processed to estimate it. */
  etaSeconds: number | null;
  /** True while the audio engine (ffmpeg) is loading. */
  engine: boolean;
  /** 0 = running or not queued, n = n-th place in the waiting line. */
  queued: number;
}

export const IDLE_STATE: WhisperState = { phase: "idle", progress: 0, error: null, etaSeconds: null, engine: false, queued: 0 };

export const SAMPLE_RATE = 16000;
/** Smaller files are decoded by the browser itself (fast, no extra download). */
export const SMALL_BYTES = 60 * 1024 * 1024;

export type WhisperQuality = "fast" | "accurate" | "best";
export const MODELS: Record<WhisperQuality, string> = {
  fast: "Xenova/whisper-tiny.en",
  accurate: "Xenova/whisper-base.en",
  best: "Xenova/whisper-small.en",
};

/** The more accurate model, except on phones with little memory, where the small one is safer. */
export function defaultQuality(): WhisperQuality {
  try {
    const lowMemory = ((navigator as any).deviceMemory ?? 4) < 4;
    return window.matchMedia("(pointer: coarse)").matches && lowMemory ? "fast" : "accurate";
  } catch {
    return "accurate";
  }
}

/** Decode the audio track of a small file to 16 kHz mono Float32 with the browser's own decoder. */
export async function decodeAudio(file: File): Promise<Float32Array> {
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

export function memorySource(audio: Float32Array): AudioSource {
  return {
    tracks: [],
    track: 0,
    duration: audio.length / SAMPLE_RATE,
    chunkLen: 120,
    dispose() {},
    async get(start, len) {
      return audio.slice(Math.floor(start * SAMPLE_RATE), Math.floor((start + len) * SAMPLE_RATE));
    },
  };
}
