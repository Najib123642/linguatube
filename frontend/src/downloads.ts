/** Model downloads started from Settings; they carry on while other screens are open. */
import { useSyncExternalStore } from "react";
import { HOSTED, MODELS, deleteModel, downloadedModels, keepStorage, ownCopy, partialModels, modelUrl } from "./models";
import { loadSettings } from "./storage";
import { APP, holdScreenInApp } from "./native";
import { appModels, deleteAppModel, ensureModel, moveOldModels } from "./modelFiles";

export interface Downloads {
  /** Models already on this device. */
  done: Set<string>;
  /** Models being downloaded now: percent. */
  busy: Record<string, number>;
  /** "space": it arrived, but the phone did not keep it. */
  failed: Record<string, "net" | "space">;
  /** Stopped part-way: percent already saved; the download carries on from there. */
  partial: Record<string, number>;
}

let state: Downloads = { done: new Set(), busy: {}, failed: {}, partial: {} };
const listeners = new Set<() => void>();
const set = (p: Partial<Downloads>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
const without = <T,>(o: Record<string, T>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)) as Record<string, T>;

export async function refreshDownloads() {
  const done = await downloadedModels();
  const partial = await partialModels();
  const own = await appModels();
  own.done.forEach((m) => done.add(m));
  Object.assign(partial, own.partial);
  done.forEach((m) => delete partial[m]);
  set({ done, partial });
}

export function useDownloads(): Downloads {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Download a model ahead of time (from Settings), without transcribing anything. */
function downloadModel(model: string, onProgress: (percent: number) => void): { done: Promise<void>; cancel: () => void } {
  void keepStorage();
  if (APP) {
    const stop = new AbortController();
    return { done: ensureModel(model, onProgress, stop.signal), cancel: () => stop.abort() };
  }
  const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  let fail: (e: Error) => void = () => {};
  const done = new Promise<void>((resolve, reject) => {
    fail = reject;
    worker.onmessage = (e: MessageEvent) => {
      if (e.data.type === "download") onProgress(e.data.progress);
      else if (e.data.type === "ready") {
        if (e.data.saved === false) reject(new Error("not-saved"));
        else resolve();
      }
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

/* a phone that switches its screen off may cut the download, so keep it on meanwhile */
let lock: { release: () => Promise<void> } | null = null;
async function holdScreen() {
  try {
    const want = Object.keys(state.busy).length > 0;
    if (APP) return holdScreenInApp("download", want);
    if (want && !lock) {
      const got = await (navigator as any).wakeLock?.request("screen");
      got?.addEventListener?.("release", () => {
        if (lock === got) lock = null;
      });
      lock = got ?? null;
    } else if (!want && lock) {
      const old = lock;
      lock = null;
      await old.release();
    }
  } catch {
    /* best effort */
  }
}
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void holdScreen());
window.addEventListener("online", () => Object.keys(state.failed).forEach((m) => state.failed[m] === "net" && void startDownload(m)));

const cancels = new Map<string, () => void>();

/** A video is about to use this model: its own worker takes over the download, so two never write at once. */
export function stopDownload(model: string) {
  cancels.get(model)?.();
}

export async function startDownload(model: string) {
  if (state.busy[model] !== undefined) return;
  set({ busy: { ...state.busy, [model]: state.partial[model] ?? 0 }, failed: without(state.failed, model) });
  void holdScreen();
  try {
    const task = downloadModel(model, (p) => set({ busy: { ...state.busy, [model]: Math.min(99, Math.round(p)) } }));
    cancels.set(model, task.cancel);
    await task.done;
  } catch (e) {
    const why = (e as Error).message;
    if (why !== "cancelled") set({ failed: { ...state.failed, [model]: /not-saved|quota/.test(why) ? "space" : "net" } });
  }
  cancels.delete(model);
  set({ busy: without(state.busy, model) });
  void holdScreen();
  await refreshDownloads();
}

export async function removeDownload(model: string) {
  await deleteModel(model);
  await deleteAppModel(model);
  await refreshDownloads();
}

/* The website brings its English model along: get it ready by itself, so nobody has to choose one first. */
const AUTO_KEY = "linguatube_auto_model";

async function getReady() {
  const model = MODELS[loadSettings().quality];
  if (!HOSTED.includes(model) || state.done.has(model) || !navigator.onLine) return;
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const source = modelUrl(model, "config.json");
  if ((await ownCopy(source)) === source) return; // this site has no copy of its own
  // a phone that cannot manage it must not try again on every visit
  const tries = Number(localStorage.getItem(AUTO_KEY)) || 0;
  if (tries >= 5) return;
  localStorage.setItem(AUTO_KEY, String(tries + 1));
  await startDownload(model);
  if (state.done.has(model)) localStorage.removeItem(AUTO_KEY);
}

void refreshDownloads().then(async () => {
  if (!APP) return void setTimeout(() => void getReady().catch(() => {}), 4000);
  // models an earlier version kept in the web view's cache move into the app's own folder
  await moveOldModels().catch(() => {});
  await refreshDownloads();
});
