/**
 * Background subtitle queue.
 *
 * Jobs live in this module, not in a React component, so switching video / screen / opening the
 * library never cancels them. One job runs at a time; the rest wait in line. Every finished slice is
 * written straight to localStorage, so the open video (or the library) can show it immediately, and a
 * reload or a crash only loses the slice that was being worked on.
 */
import { useSyncExternalStore } from "react";
import type { TranscriptItem } from "./types";
import type { AudioSource } from "./audio/ffmpegExtract";
import { IDLE_STATE, MODELS, SAMPLE_RATE, SMALL_BYTES, decodeAudio, defaultQuality, memorySource, type WhisperPhase, type WhisperQuality, type WhisperState } from "./whisper";
import { quietCut } from "./asrClean";
import { clearPartial, loadPartial, loadTrack, savePartial } from "./storage";
import { loadCachedTranscript, loadLibrary, localNameFromId, makeThumbnail, saveCachedTranscript, upsertEntry } from "./library";
import { loadVideo, saveVideo } from "./videoStore";

export type JobStatus = "queued" | "running" | "stopped" | "needs-file" | "done" | "error";

export interface Job {
  id: string;
  title: string;
  quality: WhisperQuality;
  /** Audio track to transcribe; undefined = the English one if the file marks it. */
  track?: number;
  status: JobStatus;
  phase: WhisperPhase;
  progress: number;
  etaSeconds: number | null;
  engine: boolean;
  doneUntil: number;
  total: number;
  error: string | null;
}

const KEY = "linguatube_jobs";

/* ── store ── */

let jobs: Job[] = [];
let snapshot: Job[] = [];
const files = new Map<string, File>();
const listeners = new Set<() => void>();

function persist() {
  try {
    const slim = jobs.map((j) => ({ id: j.id, title: j.title, quality: j.quality, track: j.track, status: j.status, error: j.error }));
    localStorage.setItem(KEY, JSON.stringify(slim));
  } catch {
    /* ignore */
  }
}

function emit() {
  snapshot = jobs.slice();
  persist();
  listeners.forEach((l) => l());
}

function patch(id: string, p: Partial<Job>) {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...p } : j));
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useJobs(): Job[] {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** What the transcript area of one video should show. */
export function stateForJob(job: Job | undefined, all: Job[]): WhisperState {
  if (!job) return IDLE_STATE;
  if (job.status === "queued") {
    const ahead = all.filter((j) => j.status === "running" || j.status === "queued").findIndex((j) => j.id === job.id);
    return { ...IDLE_STATE, phase: "decoding", queued: Math.max(1, ahead) };
  }
  if (job.status === "running") {
    return { phase: job.phase === "idle" ? "decoding" : job.phase, progress: job.progress, error: null, etaSeconds: job.etaSeconds, engine: job.engine, queued: 0 };
  }
  if (job.status === "error") return { ...IDLE_STATE, phase: "error", error: job.error };
  return IDLE_STATE;
}

/* ── keeping the phone / PC awake while work is running ── */

let lock: { release: () => Promise<void> } | null = null;
let keepAlive: HTMLAudioElement | null = null;

function silentWavUrl(): string {
  // 1 s of silence, 8 kHz, 8-bit mono
  const n = 8000;
  const b = new Uint8Array(44 + n);
  const dv = new DataView(b.buffer);
  const w = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  w(0, "RIFF"); dv.setUint32(4, 36 + n, true); w(8, "WAVEfmt "); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 8000, true); dv.setUint32(28, 8000, true);
  dv.setUint16(32, 1, true); dv.setUint16(34, 8, true); w(36, "data"); dv.setUint32(40, n, true);
  b.fill(128, 44);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}

async function acquireLock() {
  try {
    lock?.release().catch(() => {});
    lock = (await (navigator as any).wakeLock?.request("screen")) ?? null;
  } catch {
    lock = null;
  }
}

/** Best effort: a looping silent sound makes phones treat the page as "playing", so it is not frozen in the background. */
function startKeepAlive() {
  void acquireLock();
  try {
    if (!keepAlive) {
      keepAlive = new Audio(silentWavUrl());
      keepAlive.loop = true;
    }
    void keepAlive.play().catch(() => {});
    const ms = (navigator as any).mediaSession;
    if (ms && "MediaMetadata" in window) {
      ms.metadata = new (window as any).MediaMetadata({ title: "LinguaTube", artist: "Making subtitles…" });
      ms.playbackState = "playing";
    }
  } catch {
    /* ignore */
  }
}

function stopKeepAlive() {
  lock?.release().catch(() => {});
  lock = null;
  try {
    keepAlive?.pause();
    const ms = (navigator as any).mediaSession;
    if (ms) ms.playbackState = "none";
  } catch {
    /* ignore */
  }
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && jobs.some((j) => j.status === "running")) void acquireLock();
  });
  window.addEventListener("beforeunload", (e) => {
    if (jobs.some((j) => j.status === "running")) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

/* ── the model worker (kept between jobs, ended when the line is empty) ── */

let worker: Worker | null = null;
let workerModel = "";
let modelReady = false;
let workerFailed = false;
let seq = 0;
const waiters = new Map<number, { resolve: (v: TranscriptItem[]) => void; reject: (e: Error) => void }>();
let currentId: string | null = null;
let runToken = 0;

function failAll() {
  for (const w of waiters.values()) w.reject(new Error("model"));
  waiters.clear();
}

function killWorker() {
  worker?.terminate();
  worker = null;
  workerModel = "";
  modelReady = false;
  workerFailed = false;
  failAll();
}

function ensureWorker(model: string) {
  if (worker && workerModel === model && !workerFailed) return;
  killWorker();
  const w = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  worker = w;
  workerModel = model;
  w.onmessage = (e: MessageEvent) => {
    const msg = e.data;
    if (msg.type === "download") {
      if (!modelReady && currentId) patchRunning(currentId, (j) => (j.phase === "error" ? {} : { phase: "downloading", progress: msg.progress / 100 }));
    } else if (msg.type === "ready") {
      modelReady = true;
      if (currentId) patchRunning(currentId, (j) => (j.phase === "downloading" ? { phase: "transcribing", progress: 0 } : {}));
    } else if (msg.type === "chunk-done") {
      const x = waiters.get(msg.id);
      waiters.delete(msg.id);
      x?.resolve(msg.items as TranscriptItem[]);
    } else if (msg.type === "error") {
      workerFailed = true;
      failAll();
    }
  };
  w.onerror = () => {
    workerFailed = true;
    failAll();
  };
  w.postMessage({ type: "load", model });
}

function patchRunning(id: string, f: (j: Job) => Partial<Job>) {
  const j = jobs.find((x) => x.id === id);
  if (!j || j.status !== "running") return;
  const p = f(j);
  if (Object.keys(p).length) patch(id, p);
}

function transcribe(audio: Float32Array, offset: number): Promise<TranscriptItem[]> {
  return new Promise((resolve, reject) => {
    if (!worker || workerFailed) return reject(new Error("model"));
    const id = ++seq;
    waiters.set(id, { resolve, reject });
    worker.postMessage({ type: "chunk", id, audio, offset }, [audio.buffer]);
  });
}

/* ── running one job ── */

/** First slices are short so the first subtitles show up quickly; later ones are long for speed. */
function sliceLen(from: number, max: number): number {
  const len = from < 30 ? 30 : from < 90 ? 60 : from < 210 ? 120 : 300;
  return Math.min(len, max);
}

function appendFresh(id: string, fresh: TranscriptItem[]): boolean {
  // Re-read from storage so line edits made while the job runs are kept.
  const cur = loadCachedTranscript(id) ?? [];
  const last = cur[cur.length - 1];
  const dup = last && fresh[0] && fresh[0].text === last.text && Math.abs(fresh[0].start - last.start) < 2;
  cur.push(...(dup ? fresh.slice(1) : fresh));
  return saveCachedTranscript(id, cur);
}

async function runJob(id: string) {
  const file = files.get(id);
  const job = jobs.find((j) => j.id === id);
  if (!file || !job) return;
  const token = ++runToken;
  currentId = id;
  const alive = () => runToken === token && currentId === id;
  startKeepAlive();

  const part = loadPartial(id);
  const hasText = (loadCachedTranscript(id) ?? []).length > 0;
  let from = part && hasText ? part.doneUntil : 0;
  if (hasText && !part) saveCachedTranscript(id, []); // no progress marker: start clean
  patch(id, { status: "running", phase: "decoding", progress: 0, etaSeconds: null, engine: false, error: null, doneUntil: from, total: part?.total ?? 0 });
  let source: AudioSource | null = null;

  try {
    ensureWorker(MODELS[job.quality]);
    if (modelReady) patch(id, { phase: "decoding" });

    // ffmpeg first: it sees every audio track (a dubbed movie has several). The browser's own
    // decoder only knows the default track, so it is just a fallback for small files.
    patch(id, { engine: true });
    try {
      const { openFfmpegSource, findEnglishTrack } = await import("./audio/ffmpegExtract");
      source = await openFfmpegSource(file, () => alive() && patch(id, { engine: false }), job.track ?? "auto");
      if (job.track === undefined && source.tracks.length > 1 && findEnglishTrack(source.tracks) === null) {
        // several languages and none says "English": the speech model would produce nonsense
        throw new Error("pick-track");
      }
    } catch (e) {
      source?.dispose();
      source = null;
      const m = e instanceof Error ? e.message : "";
      if (m === "pick-track" || m === "no-audio" || file.size > SMALL_BYTES) throw e;
      source = memorySource(await decodeAudio(file)); // small file, ffmpeg unavailable: browser decoder
    }
    patch(id, { engine: false });
    if (!alive()) {
      source.dispose();
      return;
    }

    const total = source.duration;
    const max = source.chunkLen;
    let baseT = 0;
    let baseP = from;
    let first = true;
    let carry = new Float32Array(0); // end of the previous slice, after its last pause

    let next: Promise<Float32Array> = source.get(from, sliceLen(from, max));
    for (;;) {
      const len = sliceLen(from, max);
      const pcm = await next;
      if (!alive()) return;
      const got = pcm.length / SAMPLE_RATE;
      if (got < 0.5) break; // nothing left

      const nextFrom = from + len;
      const more = total != null ? nextFrom < total - 0.5 : got >= len - 0.5;
      // extract the next slice while this one is being transcribed
      next = more ? source.get(nextFrom, sliceLen(nextFrom, max)) : Promise.resolve(new Float32Array(0));
      next.catch(() => {});

      // join what was held back last time, then stop at a pause so no word is cut in half
      const audio = new Float32Array(carry.length + pcm.length);
      audio.set(carry);
      audio.set(pcm, carry.length);
      const audioStart = from - carry.length / SAMPLE_RATE;
      const cut = more ? quietCut(audio) : audio.length;
      carry = audio.slice(cut);
      const cutAt = audioStart + cut / SAMPLE_RATE;

      const fresh = await transcribe(audio.slice(0, cut), audioStart);
      if (!alive()) return;
      if (!appendFresh(id, fresh)) throw new Error("storage");

      from = nextFrom;
      // the held-back tail is not done yet: a resume has to start at the cut
      const reached = more ? cutAt : from;
      const doneTo = total != null ? Math.min(reached, total) : reached;
      if (first) {
        // speed is measured after the first slice, so the model download does not count
        first = false;
        baseT = performance.now();
        baseP = doneTo;
      }
      const elapsed = (performance.now() - baseT) / 1000;
      const proc = doneTo - baseP;
      const eta = total != null && proc >= 30 ? (elapsed / proc) * (total - doneTo) : null;
      const tot = total ?? doneTo;
      savePartial(id, { doneUntil: doneTo, total: tot });
      upsertEntry({ id, kind: "local", lines: (loadCachedTranscript(id) ?? []).length });
      patch(id, { phase: "transcribing", progress: total ? Math.min(1, doneTo / total) : 0, etaSeconds: eta, engine: false, doneUntil: doneTo, total: tot });
      if (!more) break;
    }

    if (!alive()) return;
    clearPartial(id);
    const lines = (loadCachedTranscript(id) ?? []).length;
    upsertEntry({ id, kind: "local", lines });
    if (lines === 0) {
      patch(id, { status: "error", phase: "error", error: "empty", etaSeconds: null });
    } else {
      patch(id, { status: "done", phase: "idle", progress: 1, etaSeconds: null, doneUntil: total ?? 0, total: total ?? 0 });
      void keepFileForLater(id, file);
    }
  } catch (err) {
    if (!alive()) return;
    const m = err instanceof Error ? err.message : "";
    const code = m === "decode" || m === "no-audio" || m === "storage" || m === "pick-track" ? m : "model";
    patch(id, { status: "error", phase: "error", error: code, etaSeconds: null });
    if (code === "model") killWorker();
  } finally {
    source?.dispose();
  }
}

/** After a job: remember the video on this device (so it opens from the library) and make a thumbnail. */
async function keepFileForLater(id: string, file: File) {
  try {
    const entry = loadLibrary().find((e) => e.id === id);
    if (entry && !entry.hasVideo) {
      const ok = await saveVideo(id, file);
      upsertEntry({ id, kind: "local", hasVideo: ok, sizeBytes: ok ? file.size : undefined });
    }
    if (!entry?.thumb) {
      const thumb = await makeThumbnail(file);
      if (thumb) upsertEntry({ id, kind: "local", thumb });
    }
  } catch {
    /* best effort */
  }
}

let pumping = false;

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const waiting = jobs.filter((j) => j.status === "queued");
      const ready = waiting.find((j) => files.has(j.id));
      for (const j of waiting) if (!files.has(j.id)) patch(j.id, { status: "needs-file" });
      if (!ready) break;
      await runJob(ready.id);
      currentId = null;
    }
  } finally {
    pumping = false;
    currentId = null;
    killWorker();
    stopKeepAlive();
  }
  // a video added while the line was finishing must not be left waiting
  if (jobs.some((j) => j.status === "queued" && files.has(j.id))) void pump();
}

/* ── public actions ── */

/** Add a video to the line (or resume it). Returns false if it already has finished subtitles. */
export function enqueue(id: string, file: File, opts: { quality?: WhisperQuality; title?: string; track?: number } = {}): boolean {
  files.set(id, file);
  const existing = jobs.find((j) => j.id === id);
  if (existing && (existing.status === "running" || existing.status === "queued")) return true;
  const hasText = (loadCachedTranscript(id) ?? []).length > 0;
  if (hasText && !loadPartial(id)) {
    if (existing) {
      jobs = jobs.filter((j) => j.id !== id);
      emit();
    }
    return false; // already done
  }
  if (!loadLibrary().some((e) => e.id === id)) upsertEntry({ id, kind: "local", sizeBytes: file.size, title: opts.title });
  const part = loadPartial(id);
  const job: Job = {
    id,
    title: opts.title ?? existing?.title ?? loadLibrary().find((e) => e.id === id)?.title ?? localNameFromId(id),
    quality: opts.quality ?? existing?.quality ?? defaultQuality(),
    track: opts.track ?? loadTrack(id) ?? undefined,
    status: "queued",
    phase: "idle",
    progress: part && part.total ? part.doneUntil / part.total : 0,
    etaSeconds: null,
    engine: false,
    doneUntil: part?.doneUntil ?? 0,
    total: part?.total ?? 0,
    error: null,
  };
  jobs = existing ? jobs.map((j) => (j.id === id ? job : j)) : [...jobs, job];
  emit();
  void pump();
  return true;
}

/** Stop a running or waiting job. What is already made stays saved. */
export function stopJob(id: string) {
  const j = jobs.find((x) => x.id === id);
  if (!j) return;
  if (j.status === "running") {
    runToken++;
    killWorker();
  }
  if (j.status === "running" || j.status === "queued") patch(id, { status: "stopped", phase: "idle", etaSeconds: null, engine: false });
}

export function removeJob(id: string) {
  stopJob(id);
  files.delete(id);
  jobs = jobs.filter((j) => j.id !== id);
  emit();
}

export function clearFinished() {
  jobs = jobs.filter((j) => j.status !== "done" && j.status !== "error");
  emit();
}

export const hasFile = (id: string) => files.has(id);
export const getFile = (id: string) => files.get(id);

/** Hand over a picked file: a job that lost its file after a reload carries on by itself. */
export function attachFile(id: string, file: File) {
  const j = jobs.find((x) => x.id === id);
  if (j && j.status === "needs-file") enqueue(id, file, { quality: j.quality, title: j.title });
  else files.set(id, file);
}

/* ── after a reload: pick the unfinished work up again where files were kept on the device ── */

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "[]");
    if (!Array.isArray(saved)) return;
    jobs = saved
      .filter((s) => s && typeof s.id === "string")
      .map((s): Job => {
        const p = loadPartial(s.id);
        const unfinished = s.status === "queued" || s.status === "running";
        return {
          id: s.id,
          title: s.title || localNameFromId(s.id),
          quality: s.quality === "fast" ? "fast" : "accurate",
          track: typeof s.track === "number" ? s.track : undefined,
          status: unfinished ? "queued" : s.status,
          phase: "idle",
          progress: p && p.total ? p.doneUntil / p.total : 0,
          etaSeconds: null,
          engine: false,
          doneUntil: p?.doneUntil ?? 0,
          total: p?.total ?? 0,
          error: s.error ?? null,
        };
      });
    snapshot = jobs.slice();
    const todo = jobs.filter((j) => j.status === "queued");
    if (!todo.length) return;
    void (async () => {
      for (const j of todo) {
        const f = await loadVideo(j.id);
        if (f) files.set(j.id, f);
      }
      void pump(); // jobs without a stored file become "needs-file" there
    })();
  } catch {
    /* ignore */
  }
}

restore();
