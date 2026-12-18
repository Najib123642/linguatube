/** Small localStorage helpers: resume position, per-video sync, settings, backup. */

const POS = "linguatube_pos_";
const SYNC = "linguatube_sync_";
const SETTINGS = "linguatube_settings";
const TARGET = "linguatube_target_lang";

export function loadPosition(id: string): number {
  try {
    const n = parseFloat(localStorage.getItem(POS + id) || "0");
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function savePosition(id: string, seconds: number) {
  try {
    if (seconds > 0) localStorage.setItem(POS + id, String(Math.round(seconds * 10) / 10));
    else localStorage.removeItem(POS + id);
  } catch {
    /* ignore */
  }
}

export function loadSync(id: string): number {
  try {
    const n = parseFloat(localStorage.getItem(SYNC + id) || "0");
    return Number.isFinite(n) ? Math.max(-2, Math.min(2, n)) : 0;
  } catch {
    return 0;
  }
}

export function saveSync(id: string, value: number) {
  try {
    if (value === 0) localStorage.removeItem(SYNC + id);
    else localStorage.setItem(SYNC + id, String(value));
  } catch {
    /* ignore */
  }
}

/* ── unfinished subtitle generation (long movies) ── */

const PARTIAL = "linguatube_partial_";
export interface Partial { doneUntil: number; total: number }

export function loadPartial(id: string): Partial | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PARTIAL + id) || "null");
    if (raw && typeof raw.doneUntil === "number" && typeof raw.total === "number") return raw;
  } catch {
    /* ignore */
  }
  return null;
}

export function savePartial(id: string, p: Partial) {
  try {
    localStorage.setItem(PARTIAL + id, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export function clearPartial(id: string) {
  try {
    localStorage.removeItem(PARTIAL + id);
  } catch {
    /* ignore */
  }
}

/** Remove everything per-video that is not the transcript itself. */
const TRACK = "linguatube_track_";

/** The audio language the learner picked for a video (ffmpeg audio index), or null = not chosen. */
export function loadTrack(id: string): number | null {
  try {
    const v = localStorage.getItem(TRACK + id);
    return v == null ? null : Number(v);
  } catch {
    return null;
  }
}

export function saveTrack(id: string, track: number) {
  try {
    localStorage.setItem(TRACK + id, String(track));
  } catch {
    /* ignore */
  }
}

export function clearVideoExtras(id: string) {
  try {
    localStorage.removeItem(TRACK + id);
    localStorage.removeItem(POS + id);
    localStorage.removeItem(SYNC + id);
    localStorage.removeItem(PARTIAL + id);
  } catch {
    /* ignore */
  }
}

export function loadTargetLang(): string {
  try {
    return localStorage.getItem(TARGET) || "fa";
  } catch {
    return "fa";
  }
}

export function saveTargetLang(code: string) {
  try {
    localStorage.setItem(TARGET, code);
  } catch {
    /* ignore */
  }
}

/* ── settings ── */

export type SubSize = "s" | "m" | "l" | "xl";
export interface Settings {
  subSize: SubSize;
  autoPause: boolean;
}
export const SUB_SCALE: Record<SubSize, number> = { s: 0.85, m: 1, l: 1.25, xl: 1.5 };

export function loadSettings(): Settings {
  const d: Settings = { subSize: "m", autoPause: false };
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS) || "{}");
    if (raw.subSize in SUB_SCALE) d.subSize = raw.subSize;
    if (typeof raw.autoPause === "boolean") d.autoPause = raw.autoPause;
  } catch {
    /* defaults */
  }
  return d;
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(SETTINGS, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/* ── backup ── */

const BACKUP_APP = "linguatube-backup";

export function buildBackup(): { text: string; keys: number } {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith("linguatube_")) continue;
    const v = localStorage.getItem(k);
    if (v !== null) data[k] = v;
  }
  return {
    text: JSON.stringify({ app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), data }),
    keys: Object.keys(data).length,
  };
}

export function downloadText(filename: string, text: string, mime = "text/plain") {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Returns the number of restored keys, or -1 if the file is not a LinguaTube backup. */
export function restoreBackup(text: string): number {
  try {
    const obj = JSON.parse(text);
    if (obj?.app !== BACKUP_APP || typeof obj.data !== "object" || obj.data === null) return -1;
    let n = 0;
    for (const [k, v] of Object.entries(obj.data)) {
      if (!k.startsWith("linguatube_") || typeof v !== "string") continue;
      localStorage.setItem(k, v);
      n++;
    }
    return n;
  } catch {
    return -1;
  }
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (e && typeof e.usage === "number" && typeof e.quota === "number") return { usage: e.usage, quota: e.quota };
  } catch {
    /* ignore */
  }
  return null;
}
