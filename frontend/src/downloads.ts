/** Model downloads started from Settings; they carry on while other screens are open. */
import { useSyncExternalStore } from "react";
import { deleteModel, downloadModel, downloadedModels } from "./models";

export interface Downloads {
  /** Models already on this device. */
  done: Set<string>;
  /** Models being downloaded now: percent. */
  busy: Record<string, number>;
  failed: Record<string, boolean>;
}

let state: Downloads = { done: new Set(), busy: {}, failed: {} };
const listeners = new Set<() => void>();
const set = (p: Partial<Downloads>) => {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
};
const without = <T,>(o: Record<string, T>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)) as Record<string, T>;

export async function refreshDownloads() {
  set({ done: await downloadedModels() });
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

export async function startDownload(model: string) {
  if (state.busy[model] !== undefined) return;
  set({ busy: { ...state.busy, [model]: 0 }, failed: without(state.failed, model) });
  try {
    await downloadModel(model, (p) => set({ busy: { ...state.busy, [model]: Math.min(99, Math.round(p)) } })).done;
  } catch {
    set({ failed: { ...state.failed, [model]: true } });
  }
  set({ busy: without(state.busy, model) });
  await refreshDownloads();
}

export async function removeDownload(model: string) {
  await deleteModel(model);
  await refreshDownloads();
}

void refreshDownloads();
