/** The speech models: which one a video needs, whether it is already on the device, download and delete. */

export type Quality = "fast" | "accurate" | "best";
export type MultiQuality = "light" | "strong";

/** English-only models: smaller and better at English than the multilingual ones. */
export const MODELS: Record<Quality, string> = {
  fast: "Xenova/whisper-tiny.en",
  accurate: "Xenova/whisper-base.en",
  best: "Xenova/whisper-small.en",
};
/** One multilingual model understands every language. */
export const MULTI_MODELS: Record<MultiQuality, string> = {
  light: "Xenova/whisper-base",
  strong: "Xenova/whisper-small",
};
/** Approximate download size in MB. */
export const MODEL_MB: Record<string, number> = {
  "Xenova/whisper-tiny.en": 40,
  "Xenova/whisper-base.en": 80,
  "Xenova/whisper-small.en": 250,
  "Xenova/whisper-base": 80,
  "Xenova/whisper-small": 250,
};

export const isMultilingual = (model: string) => !model.endsWith(".en");

export const modelFor = (lang: string, quality: Quality, multi: MultiQuality) =>
  lang === "en" ? MODELS[quality] : MULTI_MODELS[multi];

/** The cache transformers.js fills. The service worker must never delete it. */
const CACHE = "transformers-cache";
const PARTS = ["encoder_model_quantized.onnx", "decoder_model_merged_quantized.onnx"];

export async function downloadedModels(): Promise<Set<string>> {
  try {
    if (!(await caches.has(CACHE))) return new Set();
    const urls = (await (await caches.open(CACHE)).keys()).map((r) => r.url);
    return new Set(
      Object.keys(MODEL_MB).filter((m) => PARTS.every((f) => urls.some((u) => u.includes(`/${m}/`) && u.endsWith(f)))),
    );
  } catch {
    return new Set();
  }
}

export async function deleteModel(model: string): Promise<void> {
  try {
    const cache = await caches.open(CACHE);
    for (const r of await cache.keys()) if (r.url.includes(`/${model}/`)) await cache.delete(r);
  } catch {
    /* nothing stored */
  }
}

/** Ask the browser not to throw our downloads away when the device runs low on space. */
export async function keepStorage(): Promise<void> {
  try {
    if (!(await navigator.storage?.persisted?.())) await navigator.storage?.persist?.();
  } catch {
    /* best effort */
  }
}

/** Download a model ahead of time (from Settings), without transcribing anything. */
export function downloadModel(model: string, onProgress: (percent: number) => void): { done: Promise<void>; cancel: () => void } {
  void keepStorage();
  const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  let fail: (e: Error) => void = () => {};
  const done = new Promise<void>((resolve, reject) => {
    fail = reject;
    worker.onmessage = (e: MessageEvent) => {
      if (e.data.type === "download") onProgress(e.data.progress);
      else if (e.data.type === "ready") resolve();
      else if (e.data.type === "error") reject(new Error(e.data.message || "model"));
    };
    worker.onerror = (e) => reject(new Error(e.message || "worker-crash"));
    worker.postMessage({ type: "load", model });
  }).finally(() => worker.terminate());
  return {
    done,
    cancel: () => {
      worker.terminate();
      fail(new Error("cancelled"));
    },
  };
}
