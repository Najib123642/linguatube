/**
 * "Recognise again": hear one sentence once more, and compare a new set of subtitles with the one
 * it replaced (kept on the device so it can be brought back).
 */
import type { TranscriptItem } from "./types";
import { findEnglishTrack, type AudioTrackInfo } from "./audio/ffmpegExtract";
import { trackForLang } from "./languages";
import { isMultilingual } from "./models";
import { ensureModel, filesFor } from "./modelFiles";
import { SMALL_BYTES, decodeAudio, memorySource } from "./whisper";

/* ── the subtitles before the last "recognise again" ── */

const PREV = "linguatube_prev_";

export function savePrevious(id: string, items: TranscriptItem[]) {
  try {
    localStorage.setItem(PREV + id, JSON.stringify(items));
  } catch {
    /* storage full: there is just no way back this time */
  }
}

export function loadPrevious(id: string): TranscriptItem[] | null {
  try {
    const list = JSON.parse(localStorage.getItem(PREV + id) || "null");
    return Array.isArray(list) && list.length ? list : null;
  } catch {
    return null;
  }
}

export function dropPrevious(id: string) {
  try {
    localStorage.removeItem(PREV + id);
  } catch {
    /* ignore */
  }
}

/* ── what changed ── */

export const plainWords = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/).filter(Boolean);

export interface Change {
  index: number; // line in the new subtitles
  time: number;
  before: string;
  after: string;
}

/** New lines whose words were not said the same way, in the same place, before. Line breaks may differ. */
export function changedLines(before: TranscriptItem[], after: TranscriptItem[]): Change[] {
  const out: Change[] = [];
  let from = 0;
  after.forEach((line, index) => {
    const start = line.start;
    const end = line.start + line.duration;
    while (from < before.length && before[from].start + before[from].duration < start - 4) from++;
    const near: TranscriptItem[] = [];
    for (let i = from; i < before.length && before[i].start <= end + 4; i++) near.push(before[i]);
    const old = ` ${plainWords(near.map((x) => x.text).join(" ")).join(" ")} `;
    const now = plainWords(line.text).join(" ");
    if (!now || old.includes(` ${now} `)) return;
    const same = near.filter((x) => {
      const mid = x.start + x.duration / 2;
      return mid >= start - 0.5 && mid <= end + 0.5;
    });
    out.push({ index, time: start, before: (same.length ? same : near.slice(0, 2)).map((x) => x.text).join(" "), after: line.text });
  });
  return out;
}

/* ── one sentence once more ── */

export interface ClipJob {
  file: File;
  model: string;
  lang: string;
  track: number | null;
  start: number;
  end: number;
}

/** Listens to just that part of the sound. `onStep` reports the model download (percent), then "listen". */
export async function hearClip(job: ClipJob, onStep: (step: number | "listen") => void): Promise<string> {
  const from = Math.max(0, job.start - 0.25);
  const length = job.end + 0.35 - from;
  let audio: Float32Array;
  try {
    const { openFfmpegSource } = await import("./audio/ffmpegExtract");
    const choose = (tracks: AudioTrackInfo[]) =>
      job.track ?? (tracks.length === 1 ? 0 : (job.lang === "en" ? findEnglishTrack(tracks) : trackForLang(tracks, job.lang)) ?? 0);
    const source = await openFfmpegSource(job.file, undefined, choose);
    try {
      audio = await source.get(from, length);
    } finally {
      source.dispose();
    }
  } catch (e) {
    if (job.file.size > SMALL_BYTES) throw e;
    audio = await memorySource(await decodeAudio(job.file)).get(from, length);
  }

  await ensureModel(job.model, (p) => onStep(p));
  const files = await filesFor(job.model);
  const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<string>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent) => {
        const msg = e.data;
        if (msg.type === "download") onStep(Math.round(msg.progress));
        else if (msg.type === "ready") {
          onStep("listen");
          const language = isMultilingual(job.model) ? job.lang : undefined;
          worker.postMessage({ type: "chunk", id: 1, audio, offset: from, language }, [audio.buffer]);
        } else if (msg.type === "chunk-done") resolve((msg.items as TranscriptItem[]).map((x) => x.text).join(" ").trim());
        else if (msg.type === "error") reject(new Error(msg.message || "model"));
      };
      worker.onerror = (e) => reject(new Error(e.message || "worker-crash"));
      worker.postMessage({ type: "load", model: job.model, files });
    });
  } finally {
    worker.terminate();
  }
}
