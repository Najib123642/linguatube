/**
 * Background subtitle queue.
 *
 * Jobs live in this module, not in a React component, so switching video / screen never cancels
 * them. One job runs at a time; the rest wait in line. Every finished slice is written straight to
 * localStorage, so the open video can show it immediately, and a reload or a crash only loses the
 * slice that was being worked on. Queued video files are copied into the browser's storage as soon
 * as they are added, so a whole night's queue survives the app being closed.
 */
import { useSyncExternalStore } from "react";
import type { TranscriptItem } from "./types";
import type { AudioSource, AudioTrackInfo } from "./audio/ffmpegExtract";
import { SAMPLE_RATE, SMALL_BYTES, decodeAudio, memorySource, type WhisperPhase } from "./whisper";
import { quietCut, splitShort } from "./asrClean";
import { downloadedModels, isMultilingual, keepStorage, modelFor, type MultiQuality, type Quality, type StoredFiles } from "./models";
import { appModels, ensureModel, filesFor } from "./modelFiles";
import { trackForLang } from "./languages";
import { stopDownload } from "./downloads";
import { clearPartial, loadPartial, loadSettings, loadSubLang, loadSubTrack, savePartial, storageEstimate } from "./storage";
import { loadCachedTranscript, loadLibrary, localNameFromId, makeThumbnail, saveCachedTranscript, upsertEntry } from "./library";
import { deleteVideo, dropCopy, loadVideo, saveVideo } from "./videoStore";
import { APP, holdScreenInApp } from "./native";
import { BUNDLED_MODEL } from "./app";

export type JobStatus = "queued" | "running" | "stopped" | "needs-file" | "done" | "error";

export interface Job {
  id: string;
  title: string;
  quality: Quality;
  multi: MultiQuality;
  /** Language spoken in the video. */
  lang: string;
  /** A model chosen for this video; undefined = the usual one for `quality`/`multi`. */
  model?: string;
  /** Cut long sentences into short lines. */
  short?: boolean;
  /** Audio track to transcribe; undefined = the one the file marks with `lang`. */
  track?: number;
  status: JobStatus;
  phase: WhisperPhase;
  progress: number;
  etaSeconds: number | null;
  engine: boolean;
  doneUntil: number;
  total: number;
  error: string | null;
  /** The technical message behind `error`, shown small so it can be reported. */
  detail: string | null;
  /** Starts without any finished slice; stops a video that keeps killing the app. */
  attempts: number;
}

const KEY = "linguatube_jobs";

/* ── store ── */

let jobs: Job[] = [];
let snapshot: Job[] = [];
const files = new Map<string, File>();
const listeners = new Set<() => void>();

function persist() {
  try {
    const slim = jobs.map((j) => ({
      id: j.id, title: j.title, quality: j.quality, multi: j.multi, lang: j.lang, track: j.track, model: j.model, short: j.short,
      status: j.status, error: j.error, detail: j.detail, attempts: j.attempts,
    }));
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
  if (APP) return holdScreenInApp("jobs", loadSettings().awake);
  try {
    lock?.release().catch(() => {});
    lock = loadSettings().awake ? (await (navigator as any).wakeLock?.request("screen")) ?? null : null;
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
  if (APP) holdScreenInApp("jobs", false);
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

/** Apply the "keep the screen on" switch while work is running. */
export function refreshWakeLock() {
  if (jobs.some((j) => j.status === "running")) void acquireLock();
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && jobs.some((j) => j.status === "running")) void acquireLock();
  });
  // the model could not be downloaded without internet: try again by itself when it is back
  window.addEventListener("online", () => {
    for (const j of jobs.filter((x) => x.status === "error" && x.error === "net")) void retryJob(j.id);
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
let workerError = "";
let seq = 0;
const waiters = new Map<number, { resolve: (v: TranscriptItem[]) => void; reject: (e: Error) => void; heard: (share: number) => void }>();
let silent = 0; // how long the worker has said nothing, in 5 s steps
let currentId: string | null = null;
let runToken = 0;

function failAll(message = "worker-stopped") {
  for (const w of waiters.values()) w.reject(new Error(message));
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

let workerFiles: StoredFiles = {};
let modelWait: AbortController | null = null; // the app is fetching the model for the running job

function ensureWorker(model: string, files?: StoredFiles) {
  if (files) workerFiles = files;
  if (worker && workerModel === model && !workerFailed) return;
  killWorker();
  const w = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  worker = w;
  workerModel = model;
  w.onmessage = (e: MessageEvent) => {
    const msg = e.data;
    silent = 0;
    if (msg.type === "download") {
      if (!modelReady && currentId) downloading(currentId, msg.progress);
    } else if (msg.type === "ready") {
      modelReady = true;
      if (currentId) patchRunning(currentId, (j) => (j.phase === "downloading" ? { phase: "transcribing" } : {}));
    } else if (msg.type === "heard") {
      waiters.get(msg.id)?.heard(msg.share);
    } else if (msg.type === "chunk-done") {
      const x = waiters.get(msg.id);
      waiters.delete(msg.id);
      x?.resolve(msg.items as TranscriptItem[]);
    } else if (msg.type === "error") {
      workerFailed = true;
      workerError = String(msg.message || "model");
      failAll(workerError);
    }
  };
  w.onerror = (e) => {
    // a worker that dies without a message has almost always run out of memory
    workerFailed = true;
    workerError = e.message || "worker-crash";
    failAll(workerError);
  };
  w.postMessage({ type: "load", model, files: workerFiles });
}

function patchRunning(id: string, f: (j: Job) => Partial<Job>) {
  const j = jobs.find((x) => x.id === id);
  if (!j || j.status !== "running") return;
  const p = f(j);
  if (Object.keys(p).length) patch(id, p);
}

function transcribe(audio: Float32Array, offset: number, language: string | undefined, heard: (share: number) => void): Promise<TranscriptItem[]> {
  return new Promise((resolve, reject) => {
    if (!worker || workerFailed) return reject(new Error(workerError || "model"));
    const id = ++seq;
    // A worker that runs out of memory can stop answering without any error: do not wait for ever.
    // Counted in timer steps, so time the phone spent asleep does not count.
    silent = 0;
    const watch = setInterval(() => {
      if (++silent < 96) return; // 8 minutes without a word
      workerFailed = true;
      workerError = "worker-crash";
      worker?.terminate();
      failAll(workerError);
    }, 5000);
    waiters.set(id, {
      resolve: (v) => (clearInterval(watch), resolve(v)),
      reject: (e) => (clearInterval(watch), reject(e)),
      heard,
    });
    worker.postMessage({ type: "chunk", id, audio, offset, language }, [audio.buffer]);
  });
}

/* ── one percentage per job, only ever forwards ── */

/** `at`: the number shown (0..1). Between reports it creeps toward `ceiling`. `share`: the part of the bar the model download takes. */
const meter = { at: 0, ceiling: 0, share: 0, fetch: false };

function advance(id: string, value: number) {
  meter.at = Math.max(meter.at, Math.min(0.99, value));
  const shown = Math.floor(meter.at * 100) / 100;
  patchRunning(id, (j) => (shown > j.progress ? { progress: shown } : {}));
}

function downloading(id: string, percent: number) {
  if (!meter.fetch) return; // the model is already on the device: nothing to tell
  meter.share = 0.3;
  patchRunning(id, (j) => (j.phase === "error" || j.phase === "downloading" ? {} : { phase: "downloading" }));
  advance(id, (meter.share * percent) / 100);
  meter.ceiling = Math.max(meter.ceiling, meter.at);
}

/* ── running one job ── */

/** First slices are short so the first subtitles show up quickly; later ones are long for speed. */
function sliceLen(from: number, max: number): number {
  const len = from < 30 ? 30 : from < 90 ? 60 : from < 210 ? 120 : 300;
  return Math.min(len, max);
}

function appendFresh(id: string, heard: TranscriptItem[], short?: boolean): boolean {
  const fresh = short ? splitShort(heard) : heard;
  // Re-read from storage so line edits made while the job runs are kept.
  const cur = loadCachedTranscript(id) ?? [];
  const last = cur[cur.length - 1];
  const dup = last && fresh[0] && fresh[0].text === last.text && Math.abs(fresh[0].start - last.start) < 2;
  cur.push(...(dup ? fresh.slice(1) : fresh));
  return saveCachedTranscript(id, cur);
}

/** Turns a raw error into something the person can act on. */
function classify(message: string): string {
  if (["decode", "no-audio", "storage", "pick-track"].includes(message)) return message;
  if (!navigator.onLine || /failed to fetch|networkerror|network error|load failed|could not locate|err_/i.test(message)) return "net";
  if (/memory|alloc|rangeerror|out of bounds|worker-crash|invalid array length/i.test(message)) return "memory";
  if (/quota/i.test(message)) return "storage";
  return "model";
}

async function runJob(id: string) {
  const file = files.get(id);
  const job = jobs.find((j) => j.id === id);
  if (!file || !job) return;
  const token = ++runToken;
  currentId = id;
  const alive = () => runToken === token && currentId === id;
  startKeepAlive();
  void keepStorage(); // the model downloaded now must still be there next week

  const part = loadPartial(id);
  const hasText = (loadCachedTranscript(id) ?? []).length > 0;
  let from = part && hasText ? part.doneUntil : 0;
  if (hasText && !part) saveCachedTranscript(id, []); // no progress marker: start clean
  const startAt = part && from && part.total ? from / part.total : 0;
  Object.assign(meter, { at: startAt, ceiling: startAt + 0.03, share: 0, fetch: false });
  patch(id, { status: "running", phase: "decoding", progress: Math.floor(startAt * 100) / 100, etaSeconds: null, engine: false, error: null, detail: null, attempts: job.attempts + 1, doneUntil: from, total: part?.total ?? 0 });
  let source: AudioSource | null = null;

  try {
    // an English-only model cannot write another language, whatever was chosen before
    const model = job.model && (job.lang === "en" || isMultilingual(job.model)) ? job.model : modelFor(job.lang, job.quality, job.multi);
    const language = isMultilingual(model) ? job.lang : undefined;
    const here = model === BUNDLED_MODEL || (await downloadedModels()).has(model) || (APP && (await appModels()).done.includes(model));
    if (!alive()) return;
    meter.fetch = !here;
    if (!APP) stopDownload(model);
    let own: StoredFiles = {};
    if (APP) {
      modelWait = new AbortController();
      await ensureModel(model, (p) => downloading(id, p), modelWait.signal);
      own = await filesFor(model);
      if (!alive()) return;
      patch(id, { phase: "decoding" });
    }
    ensureWorker(model, own);
    if (modelReady) patch(id, { phase: "decoding" });

    // ffmpeg first: it sees every audio track (a dubbed movie has several). The browser's own
    // decoder only knows the default track, so it is just a fallback for small files.
    patch(id, { engine: true });
    let reopen: (() => Promise<AudioSource>) | null = null;
    try {
      const { openFfmpegSource, findEnglishTrack } = await import("./audio/ffmpegExtract");
      // never the track that happens to be playing: someone may listen in Persian and want English
      const choose = (tracks: AudioTrackInfo[]) => {
        if (job.track !== undefined) return job.track;
        if (tracks.length === 1) return 0;
        const found = job.lang === "en" ? findEnglishTrack(tracks) : trackForLang(tracks, job.lang);
        if (found === null) throw new Error("pick-track");
        return found;
      };
      source = await openFfmpegSource(file, () => alive() && patch(id, { engine: false }), choose);
      const used = source.track;
      reopen = () => openFfmpegSource(file, undefined, used);
    } catch (e) {
      source = null;
      const m = e instanceof Error ? e.message : "";
      if (m === "pick-track" || m === "no-audio" || file.size > SMALL_BYTES) throw e;
      source = memorySource(await decodeAudio(file)); // small file, ffmpeg unavailable: browser decoder
    }
    patch(id, { engine: false });
    if (!alive()) return;

    const total = source.duration;
    const max = source.chunkLen;

    /** One slice of audio. After many slices of a long film ffmpeg can fail: start it again once. */
    const read = async (at: number, len: number): Promise<Float32Array> => {
      try {
        return await source!.get(at, len);
      } catch (e) {
        if (!reopen || !alive()) throw e;
        source!.dispose();
        source = await reopen();
        if (!alive()) {
          source.dispose();
          throw e;
        }
        return source.get(at, len);
      }
    };
    /** Where a moment of the video sits on the bar. */
    const onBar = (seconds: number) => meter.share + (1 - meter.share) * Math.min(1, seconds / (total || Infinity));
    /** Speech to text for one piece, retried once with a fresh worker. */
    const hear = async (audio: Float32Array, offset: number): Promise<TranscriptItem[]> => {
      const seconds = audio.length / SAMPLE_RATE;
      // the next report comes within one 20 s window: the number may creep that far, not past it
      const reach = (at: number) => (meter.ceiling = onBar(offset + Math.min(seconds, at + 18)));
      reach(0);
      const heard = (share: number) => {
        if (!alive()) return;
        patchRunning(id, (j) => (j.phase === "transcribing" ? {} : { phase: "transcribing" }));
        advance(id, onBar(offset + share * seconds));
        reach(share * seconds);
      };
      try {
        return await transcribe(audio.slice(), offset, language, heard);
      } catch (e) {
        if (!alive()) throw e;
        killWorker();
        ensureWorker(model);
        return transcribe(audio.slice(), offset, language, heard);
      }
    };

    let baseT = 0;
    let baseP = from;
    let first = true;
    let carry = new Float32Array(0); // end of the previous slice, after its last pause

    let next: Promise<Float32Array> = read(from, sliceLen(from, max));
    for (;;) {
      const len = sliceLen(from, max);
      const pcm = await next;
      if (!alive()) return;
      const got = pcm.length / SAMPLE_RATE;
      if (got < 0.5 && carry.length === 0) break; // nothing left

      const nextFrom = from + len;
      const more = got >= 0.5 && (total != null ? nextFrom < total - 0.5 : got >= len - 0.5);

      // join what was held back last time, then stop at a pause so no word is cut in half
      const audio = new Float32Array(carry.length + pcm.length);
      audio.set(carry);
      audio.set(pcm, carry.length);
      const audioStart = from - carry.length / SAMPLE_RATE;
      const cut = more ? quietCut(audio) : audio.length;
      carry = audio.slice(cut);
      const cutAt = audioStart + cut / SAMPLE_RATE;

      const fresh = await hear(audio.slice(0, cut), audioStart);
      if (!alive()) return;
      if (!appendFresh(id, fresh, job.short)) throw new Error("storage");
      // extract the next slice after this one, so a failed extraction cannot go unnoticed
      next = more ? read(nextFrom, sliceLen(nextFrom, max)) : Promise.resolve(new Float32Array(0));
      next.catch(() => {});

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
      patch(id, { phase: "transcribing", etaSeconds: eta, engine: false, attempts: 0, doneUntil: doneTo, total: tot });
      advance(id, onBar(doneTo));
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
      keepFileForLater(id, file);
      if (APP) dropLineCopy(id);
    }
  } catch (err) {
    if (!alive()) return;
    const m = err instanceof Error ? err.message : String(err);
    console.warn("subtitles failed:", m);
    const code = classify(m);
    patch(id, { status: "error", phase: "error", error: code, detail: code === m ? null : m.slice(0, 200), engine: false, etaSeconds: null });
    if (code === "model" || code === "memory" || code === "net") killWorker();
  } finally {
    source?.dispose();
  }
}

/* ── keeping the queued files on the device ── */

let saving: Promise<void> = Promise.resolve();
const ROOM_FOR_MODELS = 700 * 1024 * 1024;
/** App only: a linked video this small is copied while it waits in line, see below. */
const LINE_COPY_BYTES = 500 * 1024 * 1024;

/**
 * Remember the video on this device (so the queue and the library can open it after the app was
 * closed) and make a thumbnail. One file at a time: several movies at once would choke a phone.
 */
export function keepFileForLater(id: string, file: File): Promise<void> {
  saving = saving.then(async () => {
    try {
      const entry = loadLibrary().find((e) => e.id === id);
      if (!entry) return;
      if (!entry.hasVideo) {
        const est = await storageEstimate();
        const free = est ? est.quota - est.usage : Infinity;
        // a film the phone lets us reopen anyway is only copied when that still leaves room for the models.
        // In the app such a reopening needs a tap, so a video still in line is copied: if the phone closes
        // the app, the line carries on by itself. The copy goes away when its text is ready.
        const inLine = APP && entry.linked && file.size <= LINE_COPY_BYTES && jobs.some((j) => j.id === id && j.status !== "done");
        if ((!(APP && entry.linked) || inLine) && file.size < (entry.linked ? free - ROOM_FOR_MODELS : free * 0.9)) {
          const ok = await saveVideo(id, file);
          if (!loadLibrary().some((e) => e.id === id)) await deleteVideo(id); // removed while copying
          else upsertEntry({ id, kind: "local", hasVideo: ok, sizeBytes: file.size });
        }
      }
      if (!entry.thumb) {
        const thumb = await makeThumbnail(file);
        if (thumb && loadLibrary().some((e) => e.id === id)) upsertEntry({ id, kind: "local", thumb });
      }
      emit(); // screens re-read the library
    } catch {
      /* best effort */
    }
  });
  return saving;
}

/** A linked video's copy was only needed while it waited. */
function dropLineCopy(id: string) {
  saving = saving.then(async () => {
    const entry = loadLibrary().find((e) => e.id === id);
    if (!entry?.linked || !entry.hasVideo) return;
    await dropCopy(id);
    upsertEntry({ id, kind: "local", hasVideo: false });
    emit();
  });
}

let pumping = false;

async function pump() {
  if (pumping) return;
  pumping = true;
  // between two reports the number keeps moving, ever slower
  const creep = setInterval(() => {
    if (currentId) advance(currentId, meter.at + Math.max(0, meter.ceiling - meter.at) * 0.03);
  }, 700);
  try {
    for (;;) {
      const waiting = jobs.filter((j) => j.status === "queued");
      const ready = waiting.find((j) => files.has(j.id));
      for (const j of waiting) if (!files.has(j.id)) patch(j.id, { status: "needs-file" });
      if (!ready) break;
      await runJob(ready.id);
      currentId = null;
      // every video starts with a fresh worker: the memory the last one took is given back
      killWorker();
    }
  } finally {
    clearInterval(creep);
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
export function enqueue(id: string, file: File, opts: { title?: string; model?: string; short?: boolean } = {}): boolean {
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
  const settings = loadSettings();
  const job: Job = {
    id,
    title: loadLibrary().find((e) => e.id === id)?.title ?? opts.title ?? localNameFromId(id),
    quality: settings.quality,
    multi: settings.multi,
    lang: loadSubLang(id),
    track: loadSubTrack(id) ?? undefined,
    model: opts.model ?? existing?.model,
    short: opts.short ?? existing?.short,
    status: "queued",
    phase: "idle",
    progress: part && part.total ? part.doneUntil / part.total : 0,
    etaSeconds: null,
    engine: false,
    doneUntil: part?.doneUntil ?? 0,
    total: part?.total ?? 0,
    error: null,
    detail: null,
    attempts: 0,
  };
  jobs = existing ? jobs.map((j) => (j.id === id ? job : j)) : [...jobs, job];
  emit();
  keepFileForLater(id, file);
  void pump();
  return true;
}

/** Try a stopped or failed job again, fetching the file from this device if needed. */
export async function retryJob(id: string) {
  const file = files.get(id) ?? (await loadVideo(id, true)); // called from a tap: may ask for permission
  if (file) enqueue(id, file);
  else patch(id, { status: "needs-file", error: null, detail: null });
}

/** Move a waiting video one place forward. */
export function moveUp(id: string) {
  const i = jobs.findIndex((j) => j.id === id);
  let p = i - 1;
  while (p >= 0 && jobs[p].status !== "queued") p--;
  if (i < 0 || p < 0) return;
  const next = jobs.slice();
  [next[p], next[i]] = [next[i], next[p]];
  jobs = next;
  emit();
}

/** Stop a running or waiting job. What is already made stays saved. */
export function stopJob(id: string) {
  const j = jobs.find((x) => x.id === id);
  if (!j) return;
  if (j.status === "running") {
    runToken++;
    modelWait?.abort();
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
  files.set(id, file);
  if (j && j.status === "needs-file") enqueue(id, file, { title: j.title });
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
        const attempts = Number(s.attempts) || 0;
        const crashed = s.status === "running" && attempts >= 3; // it took the app down three times
        const unfinished = !crashed && (s.status === "queued" || s.status === "running");
        return {
          id: s.id,
          title: s.title || localNameFromId(s.id),
          quality: ["fast", "accurate", "best"].includes(s.quality) ? s.quality : "accurate",
          multi: s.multi === "strong" ? "strong" : "light",
          lang: typeof s.lang === "string" ? s.lang : "en",
          track: typeof s.track === "number" ? s.track : undefined,
          model: typeof s.model === "string" ? s.model : undefined,
          short: s.short === true,
          status: crashed ? "error" : unfinished ? "queued" : s.status,
          phase: "idle",
          progress: p && p.total ? p.doneUntil / p.total : 0,
          etaSeconds: null,
          engine: false,
          doneUntil: p?.doneUntil ?? 0,
          total: p?.total ?? 0,
          error: crashed ? "crash" : s.error ?? null,
          detail: s.detail ?? null,
          attempts,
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
