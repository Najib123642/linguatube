/// <reference lib="webworker" />
import { pipeline, env, WhisperTextStreamer } from "@huggingface/transformers";
import type { TranscriptItem } from "./types";
import { cleanItems } from "./asrClean";
import { downloadedModels, isStored, modelStore, resumableFetch, setStoredFiles, type StoredFiles } from "./models";
import { APP } from "./app";
import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import ortMjs from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";

env.allowLocalModels = false;
// a download cut off half way carries on instead of starting from zero
env.fetch = resumableFetch;
env.useCustomCache = true;
env.customCache = modelStore;
// the app carries the engine inside it instead of fetching it from a CDN
if (APP) env.backends.onnx.wasm!.wasmPaths = { wasm: ortWasm, mjs: ortMjs };

type InMsg =
  | { type: "load"; model: string; files?: StoredFiles }
  | { type: "chunk"; id: number; audio: Float32Array; offset: number; language?: string };

let asr: Promise<any> | null = null;
let asrModel = "";

function getAsr(model: string): Promise<any> {
  if (asr && asrModel === model) return asr;
  asrModel = model;
  asr = pipeline("automatic-speech-recognition", model, {
    dtype: "q8",
    device: "wasm",
    progress_callback: (p: any) => {
      // one number for all files together, so the bar does not jump back for every file
      if (p?.status === "progress_total" && typeof p.progress === "number") {
        self.postMessage({ type: "download", progress: p.progress });
      }
    },
  } as any);
  asr.catch(() => {
    asr = null; // allow a retry after a failed download
  });
  return asr;
}

let model = "";

self.onmessage = async (e: MessageEvent<InMsg>) => {
  const msg = e.data;
  try {
    if (msg.type === "load") {
      model = msg.model;
      setStoredFiles(msg.files ?? {});
      self.postMessage({ type: "download", progress: 0 });
      await getAsr(model);
      // the library works on even when the phone refused to store the files; say so
      self.postMessage({ type: "ready", saved: isStored(model) || (await downloadedModels()).has(model) });
      return;
    }

    if (msg.type === "chunk") {
      const transcriber = await getAsr(model);
      const offset = msg.offset;
      const seconds = msg.audio.length / 16000;
      const sliceEnd = offset + seconds;

      // how far into this piece the model has got: it works through 30 s windows that step 20 s
      let windows = 0;
      const tell = (at: number) =>
        self.postMessage({ type: "heard", id: msg.id, share: Math.min(1, Math.min(seconds, windows * 20 + at) / seconds) });
      const streamer = new WhisperTextStreamer(transcriber.tokenizer, {
        on_chunk_start: tell,
        on_chunk_end: tell,
        callback_function: () => {},
        on_finalize: () => {
          windows++;
          tell(0);
        },
      });

      const out: any = await transcriber(msg.audio, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true,
        streamer,
        // without this a multilingual model assumes English
        ...(msg.language ? { language: msg.language, task: "transcribe" } : {}),
      });

      const items: TranscriptItem[] = [];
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
      self.postMessage({ type: "chunk-done", id: msg.id, items: cleanItems(items, msg.audio, offset) });
    }
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
