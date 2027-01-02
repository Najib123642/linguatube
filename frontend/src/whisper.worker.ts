/// <reference lib="webworker" />
import { pipeline, env, Tensor } from "@huggingface/transformers";
import type { TranscriptItem } from "./types";
import { cleanItems } from "./asrClean";
import { downloadedModels, isStored, modelStore, resumableFetch, setStoredFiles, type StoredFiles } from "./models";
import ortWasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import ortMjs from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";

env.allowLocalModels = false;
// a download cut off half way carries on instead of starting from zero
env.fetch = resumableFetch;
env.useCustomCache = true;
env.customCache = modelStore;
// the engine comes from this site (the app carries it inside): several cores need it from the same place
env.backends.onnx.wasm!.wasmPaths = { wasm: ortWasm, mjs: ortMjs };

type InMsg =
  | { type: "load"; model: string; files?: StoredFiles }
  | { type: "chunk"; id: number; audio: Float32Array; offset: number; language?: string; detect?: string[]; fallback?: string };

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

/** Which of `candidates` is being spoken: one look by the model before it writes anything. */
async function detect(transcriber: any, audio: Float32Array, candidates: string[]): Promise<{ lang: string; prob: number }> {
  const config = transcriber.model.generation_config;
  const features = await transcriber.processor(audio);
  const out = await transcriber.model({
    ...features,
    decoder_input_ids: new Tensor("int64", BigInt64Array.from([BigInt(config.decoder_start_token_id)]), [1, 1]),
  });
  const logits = out.logits.data as Float32Array;
  const scores = candidates
    .map((code) => ({ code, id: config.lang_to_id?.[`<|${code}|>`] as number | undefined }))
    .filter((c): c is { code: string; id: number } => c.id !== undefined)
    .map((c) => ({ code: c.code, score: logits[c.id] }));
  if (!scores.length) return { lang: "en", prob: 0 };
  const top = Math.max(...scores.map((s) => s.score));
  const sum = scores.reduce((n, s) => n + Math.exp(s.score - top), 0);
  return { lang: scores.find((s) => s.score === top)!.code, prob: 1 / sum };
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

      let language = msg.language;
      let prob: number | undefined;
      if (!language && msg.detect?.length) {
        const found = await detect(transcriber, msg.audio, msg.detect);
        language = found.prob < 0.45 && msg.fallback ? msg.fallback : found.lang;
        prob = found.prob;
      }

      // a piece is never longer than the model's 30 s window, so nothing is heard twice
      const out: any = await transcriber(msg.audio, {
        return_timestamps: true,
        max_new_tokens: 300,
        // without this a multilingual model assumes English
        ...(language ? { language, task: "transcribe" } : {}),
      });

      const items: TranscriptItem[] = [];
      const chunks: { text: string; timestamp: [number, number | null] }[] = out?.chunks ?? [];
      chunks.forEach((c, i) => {
        const text = (c.text || "").replace(/\s+/g, " ").trim();
        if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) return; // drop [MUSIC], (applause) …
        const start = offset + (c.timestamp?.[0] ?? 0);
        if (start >= sliceEnd) return;
        const nextStart = chunks[i + 1]?.timestamp?.[0];
        const end =
          c.timestamp?.[1] != null
            ? offset + c.timestamp[1]
            : nextStart != null
              ? offset + nextStart
              : sliceEnd;
        items.push({ text, start, duration: Math.max(0.5, Math.min(end, sliceEnd) - start) });
      });
      self.postMessage({ type: "chunk-done", id: msg.id, items: cleanItems(items, msg.audio, offset), lang: language, prob });
    }
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
