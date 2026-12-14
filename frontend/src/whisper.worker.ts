/// <reference lib="webworker" />
import { pipeline, env } from "@huggingface/transformers";
import type { TranscriptItem } from "./types";

env.allowLocalModels = false;

const SAMPLE_RATE = 16000;
const SUPER_CHUNK_S = 120; // progress granularity; the pipeline does its own 30s windows inside

type InMsg = { type: "transcribe"; audio: Float32Array; model: string } | { type: "cancel" };

let asr: any = null;
let asrModel = "";

async function getAsr(model: string) {
  if (asr && asrModel === model) return asr;
  asrModel = model;
  asr = await pipeline("automatic-speech-recognition", model, {
    dtype: "q8",
    device: "wasm",
    progress_callback: (p: any) => {
      if (p?.status === "progress" && typeof p.progress === "number") {
        self.postMessage({ type: "download", progress: p.progress });
      }
    },
  } as any);
  return asr;
}

self.onmessage = async (e: MessageEvent<InMsg>) => {
  if (e.data.type !== "transcribe") return;
  const audio = e.data.audio;
  try {
    self.postMessage({ type: "download", progress: 0 });
    const transcriber = await getAsr(e.data.model);
    self.postMessage({ type: "progress", progress: 0 });

    const items: TranscriptItem[] = [];
    const total = audio.length;
    const step = SUPER_CHUNK_S * SAMPLE_RATE;

    for (let from = 0; from < total; from += step) {
      const slice = audio.subarray(from, Math.min(total, from + step));
      const offset = from / SAMPLE_RATE;
      const sliceEnd = offset + slice.length / SAMPLE_RATE;

      const out: any = await transcriber(slice, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true,
      });

      const chunks: { text: string; timestamp: [number, number | null] }[] = out?.chunks ?? [];
      chunks.forEach((c, i) => {
        const text = (c.text || "").replace(/\s+/g, " ").trim();
        if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) return; // drop [MUSIC], (applause) …
        const start = offset + (c.timestamp?.[0] ?? 0);
        const nextStart = chunks[i + 1]?.timestamp?.[0];
        const end =
          c.timestamp?.[1] != null
            ? offset + c.timestamp[1]
            : nextStart != null
              ? offset + nextStart
              : sliceEnd;
        items.push({ text, start, duration: Math.max(0.5, end - start) });
      });

      self.postMessage({ type: "progress", progress: Math.min(1, (from + step) / total) });
    }

    self.postMessage({ type: "done", items });
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
