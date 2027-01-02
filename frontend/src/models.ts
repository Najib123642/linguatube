/** The speech models: which one a video needs, whether it is already on the device, download and delete. */

import { APP, BUNDLED_MODEL } from "./app";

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

/** The 250 MB models need about 3.5 GB of memory while working: more than a small phone gives an app. */
export const isHeavy = (model: string) => MODEL_MB[model] >= 200;
export function lowMemory(): boolean {
  const gb = (navigator as { deviceMemory?: number }).deviceMemory;
  if (gb !== undefined) return gb <= 4;
  try {
    return window.matchMedia("(pointer: coarse)").matches; // iPhone does not say, and its limit is tight
  } catch {
    return false;
  }
}

export const modelFor = (lang: string, quality: Quality, multi: MultiQuality) =>
  lang === "en" ? MODELS[quality] : MULTI_MODELS[multi];

/** The models the website brings with it (the build puts them under /models, see vite.config.ts). */
export const HOSTED: string[] = [MODELS.fast, MODELS.accurate, MULTI_MODELS.light];

/** The website's own copy of this model file, if it has one. */
export async function ownCopy(url: string): Promise<string> {
  if (APP) return url;
  const m = url.match(/huggingface\.co\/(.+?)\/resolve\/main\/([^?]+)/);
  if (!m || !HOSTED.includes(m[1])) return url;
  const own = `${self.location.origin}/models/${m[1]}/${m[2]}`;
  try {
    const res = await fetch(own, { method: "HEAD" });
    // a missing file comes back as the app's own page
    return res.ok && !res.headers.get("content-type")?.includes("text/html") ? own : url;
  } catch {
    return url;
  }
}

/** The cache transformers.js fills. The service worker must never delete it. */
const CACHE = "transformers-cache";
const PARTS = ["encoder_model_quantized.onnx", "decoder_model_merged_quantized.onnx"];

/** Every file the speech library needs for one of these models. */
export const MODEL_FILES = [
  "config.json",
  "generation_config.json",
  "preprocessor_config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "onnx/encoder_model_quantized.onnx",
  "onnx/decoder_model_merged_quantized.onnx",
];
export const modelUrl = (model: string, file: string) => `https://huggingface.co/${model}/resolve/main/${file}`;

/** Android app: model files in the app's own folder, "<model>/<file>" -> where the page can read it. */
export type StoredFiles = Record<string, { url: string; size: number }>;
let stored: StoredFiles = {};
export const setStoredFiles = (files: StoredFiles) => {
  stored = files;
};
export const isStored = (model: string) => MODEL_FILES.every((f) => stored[`${model}/${f}`]);

const storedFor = (key: string) => {
  const m = key.match(/huggingface\.co\/(.+?)\/resolve\/[^/]+\/([^?]+)/);
  return m ? stored[`${m[1]}/${m[2]}`] : undefined;
};

/** Reads the file only when the library actually asks for its content. */
function lazyFile(url: string, size: number, type: string): Response {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(out) {
        if (!reader) {
          const got = await fetch(url);
          if (!got.ok || !got.body) throw new TypeError("network error");
          reader = got.body.getReader();
        }
        const { done, value } = await reader.read();
        if (done) out.close();
        else out.enqueue(value);
      },
    },
    { highWaterMark: 0 },
  );
  return new Response(body, { headers: { "content-type": type, "content-length": String(size) } });
}

export async function downloadedModels(): Promise<Set<string>> {
  const inside = APP ? [BUNDLED_MODEL] : [];
  try {
    const urls = (await (await caches.open(CACHE)).keys()).map((r) => r.url);
    // weights that are complete in their pieces count too (that is where they are kept now)
    const pieces = new Map<string, { size: number; total: number }>();
    for (const key of await (await caches.open(PART_STORE)).keys()) {
      const p = readPart(key);
      const sum = pieces.get(p.url) ?? { size: 0, total: p.total };
      sum.size += p.size;
      pieces.set(p.url, sum);
    }
    for (const [url, p] of pieces) if (p.total > 0 && p.size >= p.total) urls.push(url);
    return new Set(
      inside.concat(Object.keys(MODEL_MB).filter((m) => PARTS.every((f) => urls.some((u) => u.includes(`/${m}/`) && u.endsWith(f))))),
    );
  } catch {
    return new Set(inside);
  }
}

export async function deleteModel(model: string): Promise<void> {
  try {
    const cache = await caches.open(CACHE);
    for (const r of await cache.keys()) if (r.url.includes(`/${model}/`)) await cache.delete(r);
    const parts = await caches.open(PART_STORE);
    for (const r of await parts.keys()) if (readPart(r).url.includes(`/${model}/`)) await parts.delete(r);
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

/* ── resumable download: the library keeps a file only when it arrived whole, so a broken
      download is saved here in pieces and carries on from the last piece ── */

const PART_STORE = "linguatube-parts-v1";
const PART_BYTES = 1024 * 1024;
const STALL_MS = 45_000;
const TRIES = 8; // failures in a row without one new byte
// model weights only: the runtime's .wasm travels compressed, which asking for ranges would undo
const BIG = /\.(onnx|onnx_data(_\d+)?)(\?|$)/;

interface Part {
  url: string;
  at: number;
  size: number;
  total: number;
  key: Request;
}

const partKey = (url: string, at: number, size: number, total: number) =>
  `${self.location.origin}/__part?u=${encodeURIComponent(url)}&at=${at}&size=${size}&total=${total}`;

function readPart(key: Request): Part {
  const q = new URL(key.url).searchParams;
  return { url: q.get("u") ?? "", at: Number(q.get("at")), size: Number(q.get("size")), total: Number(q.get("total")), key };
}

/** The saved pieces of one file that join up from the start; anything else is thrown away. */
async function savedParts(cache: Cache, url: string): Promise<Part[]> {
  const all = (await cache.keys()).map(readPart).filter((p) => p.url === url).sort((a, b) => a.at - b.at);
  const good: Part[] = [];
  let have = 0;
  for (const p of all) {
    if (p.at === have && p.size > 0 && (!good.length || p.total === good[0].total)) {
      good.push(p);
      have += p.size;
    } else await cache.delete(p.key);
  }
  return good;
}

/** Wait a little before trying again; with no internet at all, wait for it to come back. */
export function pause(fails: number): Promise<void> {
  return new Promise((done) => {
    if (navigator.onLine) {
      setTimeout(done, Math.min(1000 * 2 ** (fails - 1), 15_000));
      return;
    }
    const go = () => {
      clearTimeout(t);
      self.removeEventListener("online", go);
      done();
    };
    const t = setTimeout(go, 10 * 60_000);
    self.addEventListener("online", go);
  });
}

async function patiently<T>(run: () => Promise<T>, tries: number): Promise<T> {
  for (let fails = 1; ; fails++) {
    try {
      return await run();
    } catch (e) {
      if (fails >= tries) throw e;
      await pause(fails);
    }
  }
}

function totalSize(res: Response, from: number): number {
  const range = res.headers.get("content-range")?.match(/\/(\d+)\s*$/);
  if (range) return Number(range[1]);
  const length = Number(res.headers.get("content-length"));
  return length ? (res.status === 206 ? from + length : length) : 0;
}

/** `fetch` for the speech library: large files resume, everything else is just retried. */
export async function resumableFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const url = String(input); // what the pieces are saved under
  const source = await ownCopy(url); // where they come from
  const plain = () => patiently(() => fetch(source === url ? input : source, init), 4);
  const method = init?.method ?? "GET";
  if (method !== "GET" || !/^https?:/.test(url) || !BIG.test(url) || new Headers(init?.headers).has("range")) return plain();
  let cache: Cache;
  try {
    cache = await caches.open(PART_STORE);
  } catch {
    return plain();
  }

  let stored = await savedParts(cache, url);
  let have = stored.reduce((n, p) => n + p.size, 0);
  let total = stored[0]?.total ?? 0;
  let abort = new AbortController();

  /** Run one network step, giving up on it if nothing arrives for a while. */
  const timed = async <T,>(step: Promise<T>): Promise<T> => {
    const t = setTimeout(() => abort.abort(), STALL_MS);
    try {
      return await step;
    } finally {
      clearTimeout(t);
    }
  };
  const request = (from: number) => {
    abort = new AbortController();
    return timed(fetch(source, { headers: { Range: `bytes=${from}-` }, cache: "no-store", signal: abort.signal }));
  };
  const forget = async () => {
    for (const p of stored) await cache.delete(p.key);
    stored = [];
    have = total = 0;
  };

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let type = "application/octet-stream";
  if (!total || have < total) {
    let res = await patiently(() => request(have), TRIES);
    // the file changed on the server, or the pieces do not fit it: start this file again
    if (have && (res.status === 416 || (res.ok && (res.status !== 206 || totalSize(res, have) !== total)))) {
      await forget();
      res = await patiently(() => request(0), TRIES);
    }
    if (!res.ok || res.status !== 206 || !res.body) return res;
    total = totalSize(res, have);
    type = res.headers.get("content-type") ?? type;
    reader = res.body.getReader();
  }

  const replay = stored.slice();
  let received = have;
  let savedTo = have;
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let fails = 0;
  const save = async () => {
    if (!pendingBytes) return;
    const piece = new Blob(pending as BlobPart[]);
    pending = [];
    pendingBytes = 0;
    // a full disk must not stop the download itself
    await cache.put(partKey(url, savedTo, piece.size, total), new Response(piece)).catch(() => {});
    savedTo += piece.size;
  };

  const body = new ReadableStream<Uint8Array>({
    async pull(out) {
      const part = replay.shift();
      if (part) {
        const hit = await cache.match(part.key);
        if (!hit) throw new TypeError("network error");
        out.enqueue(new Uint8Array(await hit.arrayBuffer()));
        return;
      }
      for (;;) {
        if (total && received >= total) {
          await save();
          out.close();
          return;
        }
        try {
          if (!reader) {
            await pause(fails);
            const res = await request(received);
            if (res.status !== 206 || !res.body) throw new Error(`HTTP ${res.status}`);
            reader = res.body.getReader();
          }
          const { done, value } = await timed(reader.read());
          if (done) {
            if (total && received < total) throw new Error("short");
            await save();
            out.close();
            return;
          }
          fails = 0;
          received += value.length;
          pending.push(value);
          pendingBytes += value.length;
          if (pendingBytes >= PART_BYTES) await save();
          out.enqueue(value);
          return;
        } catch {
          abort.abort();
          reader = undefined;
          await save(); // keep what arrived, whatever happens next
          if (++fails > TRIES) throw new TypeError("network error");
        }
      }
    },
  });
  const headers: Record<string, string> = { "content-type": type };
  if (total) headers["content-length"] = String(total);
  return new Response(body, { status: 200, headers });
}

async function wholeParts(cache: Cache, url: string): Promise<Part[] | null> {
  const parts = await savedParts(cache, url);
  const size = parts.reduce((n, p) => n + p.size, 0);
  return parts.length && parts[0].total > 0 && size === parts[0].total ? parts : null;
}

/**
 * Where the speech library keeps its files. Model weights stay in the small pieces they arrived in: they are
 * written once, instead of a second time as one huge file that a phone may refuse to store.
 */
export const modelStore = {
  async match(key: string): Promise<Response | undefined> {
    const own = APP ? storedFor(key) : undefined;
    if (own) return lazyFile(own.url, own.size, key.endsWith(".json") ? "application/json" : "application/octet-stream");
    if (APP && key.includes(`/${BUNDLED_MODEL}/resolve/`)) {
      // ".../resolve/<revision>/<file>": read the copy that came inside the app
      const file = key.split("/resolve/")[1].split("/").slice(1).join("/").split("?")[0];
      const inside = await fetch(`/models/${BUNDLED_MODEL}/${file}`).catch(() => undefined);
      if (inside?.ok && !inside.headers.get("content-type")?.includes("text/html")) return inside;
    }
    const hit = await (await caches.open(CACHE)).match(key);
    if (hit) return hit;
    if (!BIG.test(key)) return undefined;
    const cache = await caches.open(PART_STORE);
    const parts = await wholeParts(cache, key);
    if (!parts) return undefined;
    const rest = parts.slice();
    const body = new ReadableStream<Uint8Array>({
      async pull(out) {
        const part = rest.shift();
        if (!part) return out.close();
        const piece = await cache.match(part.key);
        if (!piece) throw new TypeError("network error");
        out.enqueue(new Uint8Array(await piece.arrayBuffer()));
      },
    });
    return new Response(body, { headers: { "content-type": "application/octet-stream", "content-length": String(parts[0].total) } });
  },
  async put(key: string, response: Response): Promise<void> {
    if (BIG.test(key) && (await wholeParts(await caches.open(PART_STORE), key))) return; // already kept
    await (await caches.open(CACHE)).put(key, response);
  },
};

/** Models whose download stopped part-way: roughly how much is already on the device. */
export async function partialModels(): Promise<Record<string, number>> {
  const bytes: Record<string, number> = {};
  const add = (url: string, n: number) => {
    const m = Object.keys(MODEL_MB).find((x) => url.includes(`/${x}/`));
    if (m) bytes[m] = (bytes[m] ?? 0) + n;
  };
  try {
    for (const key of await (await caches.open(PART_STORE)).keys()) add(readPart(key).url, readPart(key).size);
    if (!Object.keys(bytes).length) return {};
    const done = await caches.open(CACHE);
    for (const r of await done.keys()) {
      if (r.url.endsWith(".onnx") && Object.keys(bytes).some((m) => r.url.includes(`/${m}/`)))
        add(r.url, Number((await done.match(r))?.headers.get("content-length")) || 0);
    }
  } catch {
    return {};
  }
  for (const m of await downloadedModels()) delete bytes[m];
  return Object.fromEntries(Object.entries(bytes).map(([m, n]) => [m, Math.min(99, Math.max(1, Math.round((n / (MODEL_MB[m] * 1048576)) * 100)))]));
}
