/** Words for what a subtitle job is doing, shared by the player and the queue. */
import type { Job } from "../jobs";
import { MODEL_MB, modelFor } from "../models";
import type { useI18n } from "../contexts/I18nContext";
import { fill } from "../ui/kit";
import { formatTime } from "../utils";
import { AUTO, MIX, langName } from "../languages";

type T = ReturnType<typeof useI18n>["t"];

export function errorText(t: T, code: string | null): string {
  switch (code) {
    case "decode": return t.genErrDecode;
    case "no-audio": return t.genErrNoAudio;
    case "storage": return t.storageFull;
    case "pick-track": return t.genErrPick;
    case "empty": return t.genEmpty;
    case "net": return t.genErrNet;
    case "memory": return t.genErrMemory;
    case "crash": return t.genErrCrash;
    default: return t.genErrModel;
  }
}

/** How full the bar is: first the model arriving (once), then the text written so far. */
export const barPercent = (job: Job) => (job.phase === "downloading" ? job.download : Math.floor(job.progress * 100));

/** The name of a spoken-language choice, also the two that are not a language. */
export function spokenName(t: T, code: string): string {
  return code === AUTO ? t.langAuto : code === MIX ? t.langMix : langName(code);
}

/** "25 min", "1 h 05 min" with the units in the app's language. */
function howLong(t: T, seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} ${t.unitSec}`;
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} ${t.unitMin}` : `${Math.floor(m / 60)} ${t.unitHour} ${m % 60} ${t.unitMin}`;
}

export function runningText(t: T, job: Job, num: (x: string | number) => string): string {
  if (job.engine) return t.genEngine;
  if (job.phase === "downloading") {
    // in megabytes, so that "percent" only ever means how much of the video is written
    const mb = MODEL_MB[job.model ?? modelFor(job.lang, job.quality, job.multi)] ?? 80;
    return fill(t.genDownloading, { done: num(Math.round((job.download / 100) * mb)), total: num(mb) });
  }
  if (job.phase !== "transcribing") return t.genDecoding;
  // the percent is the part of the video already written down, nothing else
  const written = job.total
    ? ` · ${fill(t.genWritten, { done: num(formatTime(job.doneUntil)), total: num(formatTime(job.total)) })}`
    : "";
  const eta = job.etaSeconds != null ? ` · ${fill(t.genEta, { t: num(howLong(t, job.etaSeconds)) })}` : "";
  return fill(t.genTranscribing, { p: num(Math.floor(job.progress * 100)) }) + written + eta;
}
