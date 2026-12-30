/**
 * Android app only: speech models live in the app's own folder (Models.java does the downloading and
 * resumes it). The web view's cache, where earlier versions kept them, can be emptied by Android.
 */
import { Capacitor } from "@capacitor/core";
import { BUNDLED_MODEL } from "./app";
import { APP, Native, holdScreenInApp } from "./native";
import { MODEL_FILES, MODEL_MB, deleteModel, downloadedModels, modelStore, modelUrl, pause, type StoredFiles } from "./models";

interface Kept {
  root: string;
  /** finished files and their sizes */
  files: Map<string, number>;
  /** bytes on the device per model, unfinished ones included */
  bytes: Record<string, number>;
}

const modelOf = (name: string) => name.split("/").slice(0, 2).join("/");

async function kept(): Promise<Kept> {
  const got = await Native.modelFiles();
  const files = new Map<string, number>();
  const bytes: Record<string, number> = {};
  for (const f of got.files) {
    if (!/\.(part|total|move)$/.test(f.name)) files.set(f.name, f.size);
    if (!f.name.endsWith(".total")) bytes[modelOf(f.name)] = (bytes[modelOf(f.name)] ?? 0) + f.size;
  }
  return { root: got.root, files, bytes };
}

const complete = (k: Kept, model: string) => MODEL_FILES.every((f) => k.files.has(`${model}/${f}`));
const percent = (model: string, bytes: number) => Math.min(99, Math.round((bytes / ((MODEL_MB[model] ?? 100) * 1048576)) * 100));

/** Models fully kept by the app, and how far the unfinished ones got. */
export async function appModels(): Promise<{ done: string[]; partial: Record<string, number> }> {
  if (!APP) return { done: [], partial: {} };
  try {
    const k = await kept();
    const done = Object.keys(MODEL_MB).filter((m) => complete(k, m));
    const partial: Record<string, number> = {};
    for (const m of Object.keys(MODEL_MB)) if (!done.includes(m) && k.bytes[m] > 1048576) partial[m] = Math.max(1, percent(m, k.bytes[m]));
    return { done, partial };
  } catch {
    return { done: [], partial: {} };
  }
}

/** Where the speech worker finds the files of this model. */
export async function filesFor(model: string): Promise<StoredFiles> {
  const out: StoredFiles = {};
  if (!APP) return out;
  const k = await kept();
  for (const f of MODEL_FILES) {
    const name = `${model}/${f}`;
    const size = k.files.get(name);
    if (size !== undefined) out[name] = { url: Capacitor.convertFileSrc(`${k.root}/${name}`), size };
  }
  return out;
}

export async function deleteAppModel(model: string): Promise<void> {
  if (APP) await Native.modelDelete({ model }).catch(() => {});
}

/* ── downloading ── */

interface Fetching {
  done: Promise<void>;
  stop: AbortController;
  waiting: number;
  tell: Set<(percent: number) => void>;
}
const running = new Map<string, Fetching>();

async function fetchModel(model: string, tell: (percent: number) => void, stop: AbortSignal): Promise<void> {
  let k = await kept();
  if (complete(k, model)) return;
  // downloaded by an earlier version of the app and not moved yet: the worker reads it where it is
  if ((await downloadedModels()).has(model)) return;

  holdScreenInApp("model", true);
  let file = "";
  let before = 0; // the other files of this model
  let got = 0; // bytes of the file being fetched
  const listener = await Native.addListener("modelProgress", (e) => {
    if (e.name !== file) return;
    got = e.done;
    tell(percent(model, before + e.done));
  });
  const cancel = () => void Native.modelCancel({ name: file });
  stop.addEventListener("abort", cancel);
  try {
    for (const f of MODEL_FILES) {
      file = `${model}/${f}`;
      if (k.files.has(file)) continue;
      before = [...k.files].reduce((n, [name, size]) => (modelOf(name) === model ? n + size : n), 0);
      tell(percent(model, k.bytes[model] ?? 0));
      got = 0;
      for (let fails = 0, last = 0; ; ) {
        if (stop.aborted) throw new Error("cancelled");
        try {
          await Native.modelFetch({ url: modelUrl(model, f), name: file });
          break;
        } catch (e) {
          const code = (e as { code?: string }).code;
          if (stop.aborted || code === "cancelled") throw new Error("cancelled");
          if (code === "space") throw new Error("quota: no space for the model");
          if (got > last) fails = 0; // it moved on: keep trying
          last = got;
          if (++fails > 8) throw new Error("network error");
          await pause(fails);
        }
      }
      k = await kept();
    }
  } finally {
    stop.removeEventListener("abort", cancel);
    void listener.remove();
    holdScreenInApp("model", false);
  }
}

/** Resolves when the model is on the device. Two callers share one download. */
export function ensureModel(model: string, onPercent: (percent: number) => void = () => {}, signal?: AbortSignal): Promise<void> {
  if (!APP || model === BUNDLED_MODEL) return Promise.resolve();
  let job = running.get(model);
  if (!job) {
    const stop = new AbortController();
    const tell = new Set<(percent: number) => void>();
    const done = fetchModel(model, (p) => tell.forEach((f) => f(p)), stop.signal).finally(() => {
      if (running.get(model)?.stop === stop) running.delete(model);
    });
    job = { done, stop, tell, waiting: 0 };
    running.set(model, job);
  }
  const mine = job;
  mine.waiting++;
  mine.tell.add(onPercent);
  return new Promise((resolve, reject) => {
    const leave = () => {
      mine.tell.delete(onPercent);
      if (--mine.waiting === 0) {
        running.delete(model);
        mine.stop.abort();
      }
      reject(new Error("cancelled"));
    };
    signal?.addEventListener("abort", leave, { once: true });
    mine.done.then(resolve, reject).finally(() => signal?.removeEventListener("abort", leave));
  });
}

/* ── models an earlier version left in the web view's cache ── */

const PIECE = 768 * 1024;

const base64 = (bytes: Uint8Array) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

async function copy(response: Response, name: string): Promise<void> {
  const expected = Number(response.headers.get("content-length")) || 0;
  const reader = response.body!.getReader();
  const buf = new Uint8Array(PIECE);
  let used = 0;
  let offset = 0;
  const send = async (last: boolean) => {
    const data = base64(buf.subarray(0, used));
    const end = offset + used;
    if (last && expected && end !== expected) throw new Error("incomplete");
    await Native.modelWrite({ name, data, offset, total: last ? end : -1 });
    offset = end;
    used = 0;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (let i = 0; i < value.length; ) {
      if (used === PIECE) await send(false);
      const n = Math.min(PIECE - used, value.length - i);
      buf.set(value.subarray(i, i + n), used);
      used += n;
      i += n;
    }
  }
  await send(true);
}

/**
 * Move models an earlier version downloaded into the app's folder. The cached copy is removed only on a
 * later start, once the moved one is complete (nothing can be reading it then).
 */
export async function moveOldModels(): Promise<void> {
  if (!APP) return;
  const k = await kept();
  const cached = [...(await downloadedModels())].filter((m) => m !== BUNDLED_MODEL);
  for (const model of cached) {
    if (complete(k, model)) {
      await deleteModel(model);
      continue;
    }
    try {
      for (const f of MODEL_FILES) {
        const name = `${model}/${f}`;
        if (k.files.has(name)) continue;
        // newer library versions add a "?…" to some cache names, so look without it too
        const url = modelUrl(model, f);
        const hit = (await modelStore.match(url)) ?? (await (await caches.open("transformers-cache")).match(url, { ignoreSearch: true }));
        if (hit?.body) await copy(hit, name);
      }
    } catch {
      /* it stays in the cache and keeps working from there */
    }
  }
}
