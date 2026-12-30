import { apiFetch } from "./native";
import type { TranscriptItem } from "./types";
import { deleteVideo } from "./videoStore";
import { clearVideoExtras, clearPartial } from "./storage";

export interface LibraryEntry {
  id: string; // youtube id, or "local:name:size:mtime"
  kind: "youtube" | "local";
  title: string;
  thumb?: string;
  addedAt: number;
  openedAt: number;
  lines: number;
  hasVideo: boolean; // file stored on this device
  linked?: boolean; // not copied, or also: a pointer to the original file is kept
  sizeBytes?: number;
}

const KEY = "linguatube_library";
const API_BASE = import.meta.env.VITE_API_URL || "/api";

export const isLocalId = (id: string) => id.startsWith("local:");

export function loadLibrary(): LibraryEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function save(list: LibraryEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage full: thumbnails are the biggest part, drop them and retry */
    try {
      localStorage.setItem(KEY, JSON.stringify(list.map((e) => ({ ...e, thumb: undefined }))));
    } catch {
      /* give up silently */
    }
  }
}

export function sortedLibrary(list: LibraryEntry[]): LibraryEntry[] {
  return [...list].sort((a, b) => b.openedAt - a.openedAt);
}

/** Insert or merge an entry. Returns the new list. */
export function upsertEntry(
  patch: Pick<LibraryEntry, "id" | "kind"> & Partial<LibraryEntry>,
): LibraryEntry[] {
  const list = loadLibrary();
  const i = list.findIndex((e) => e.id === patch.id);
  const now = Date.now();
  if (i >= 0) {
    list[i] = { ...list[i], ...stripUndefined(patch) };
  } else {
    list.push({
      title: defaultTitle(patch.id, patch.kind),
      addedAt: now,
      openedAt: now,
      lines: 0,
      hasVideo: false,
      ...stripUndefined(patch),
    });
  }
  save(list);
  return list;
}

function stripUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

export function localNameFromId(id: string): string {
  const m = id.match(/^local:(.*):(\d+):(\d+)$/);
  return (m ? m[1] : id.replace(/^local:/, "")).replace(/\.[a-z0-9]{2,4}$/i, "");
}

export function defaultTitle(id: string, kind: "youtube" | "local"): string {
  return kind === "local" ? localNameFromId(id) : `YouTube ${id}`;
}

export const isDefaultTitle = (e: LibraryEntry) => e.kind === "youtube" && e.title === `YouTube ${e.id}`;

export const youtubeThumb = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

export async function fetchYouTubeTitle(id: string): Promise<string | null> {
  try {
    const r = await apiFetch(API_BASE, `/oembed?v=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const d = await r.json();
    return typeof d.title === "string" && d.title ? d.title : null;
  } catch {
    return null;
  }
}

/** Grab a small still from a local video (best effort, may return undefined). */
export async function makeThumbnail(file: File): Promise<string | undefined> {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = url;
    const waitFor = (ev: string) =>
      new Promise<void>((resolve, reject) => {
        const to = setTimeout(() => reject(new Error("timeout")), 6000);
        v.addEventListener(ev, () => { clearTimeout(to); resolve(); }, { once: true });
        v.addEventListener("error", () => { clearTimeout(to); reject(new Error("error")); }, { once: true });
      });
    await waitFor("loadeddata");
    v.currentTime = Math.min(1, (v.duration || 2) / 2);
    await waitFor("seeked");
    const w = 240;
    const h = Math.max(1, Math.round((w * (v.videoHeight || 9)) / (v.videoWidth || 16)));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")!.drawImage(v, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.6);
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Subtitles generated before the library existed are still in localStorage
 * (linguatube_tr_*). Add them, plus videos that only appear in saved words.
 */
export function recoverEntries(bookmarkVideoIds: string[]): LibraryEntry[] {
  const list = loadLibrary();
  const known = new Set(list.map((e) => e.id));
  const now = Date.now();
  let changed = false;

  const prefix = "linguatube_tr_";
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    if (known.has(id)) continue;
    let lines = 0;
    try {
      const arr = JSON.parse(localStorage.getItem(key) || "[]");
      lines = Array.isArray(arr) ? arr.length : 0;
    } catch { /* ignore */ }
    if (lines === 0) continue;
    const kind = isLocalId(id) ? "local" : "youtube";
    const mtime = Number(id.match(/:(\d+)$/)?.[1]);
    list.push({
      id,
      kind,
      title: defaultTitle(id, kind),
      addedAt: kind === "local" && mtime ? mtime : now,
      openedAt: kind === "local" && mtime ? mtime : now,
      lines,
      hasVideo: false,
      thumb: kind === "youtube" ? youtubeThumb(id) : undefined,
    });
    known.add(id);
    changed = true;
  }

  for (const id of bookmarkVideoIds) {
    if (known.has(id) || !/^[a-zA-Z0-9_-]{11}$/.test(id)) continue;
    list.push({
      id,
      kind: "youtube",
      title: defaultTitle(id, "youtube"),
      addedAt: now,
      openedAt: now - 1,
      lines: 0,
      hasVideo: false,
      thumb: youtubeThumb(id),
    });
    known.add(id);
    changed = true;
  }

  if (changed) save(list);
  return list;
}

export function loadCachedTranscript(id: string): TranscriptItem[] | null {
  try {
    const raw = localStorage.getItem(`linguatube_tr_${id}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** Returns false when the browser refused to store it (storage full). */
export function saveCachedTranscript(id: string, items: TranscriptItem[]): boolean {
  try {
    localStorage.setItem(`linguatube_tr_${id}`, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

export function removeLineTranslations(id: string) {
  const ltr = `linguatube_ltr_${id}_`;
  const doomed: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(ltr)) doomed.push(k);
  }
  doomed.forEach((k) => localStorage.removeItem(k));
}

/** Drop only the subtitles + their translations (the video stays in the library). */
export function deleteSubtitles(id: string): LibraryEntry[] {
  try {
    localStorage.removeItem(`linguatube_tr_${id}`);
    removeLineTranslations(id);
  } catch {
    /* ignore */
  }
  clearPartial(id);
  return upsertEntry({ id, kind: isLocalId(id) ? "local" : "youtube", lines: 0 });
}

export function renameEntry(id: string, title: string): LibraryEntry[] {
  const clean = title.trim().slice(0, 120);
  const list = loadLibrary();
  const e = list.find((x) => x.id === id);
  if (!e || !clean) return list;
  e.title = clean;
  save(list);
  return list;
}

/** Removes the video file, subtitles, translations, resume position and the library entry. (Saved words: BookmarkContext.removeByVideo.) */
export async function deleteEverywhere(id: string): Promise<LibraryEntry[]> {
  await deleteVideo(id);
  try {
    localStorage.removeItem(`linguatube_tr_${id}`);
    removeLineTranslations(id);
  } catch {
    /* ignore */
  }
  clearVideoExtras(id);
  try {
    localStorage.removeItem(`linguatube_prev_${id}`);
  } catch {
    /* ignore */
  }
  const list = loadLibrary().filter((e) => e.id !== id);
  save(list);
  return list;
}

export function formatBytes(n?: number): string {
  if (!n) return "";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
