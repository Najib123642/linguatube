/** Words for what a subtitle job is doing, shared by the player and the queue. */
import type { Job } from "../jobs";
import type { useI18n } from "../contexts/I18nContext";
import { fill } from "../ui/kit";
import { formatEta } from "../utils";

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

export function runningText(t: T, job: Job, num: (x: string | number) => string): string {
  // one number for the whole job, shown in every step
  const pct = num(Math.floor(job.progress * 100));
  if (job.engine) return fill(t.genEngine, { p: pct });
  if (job.phase === "downloading") return fill(t.genDownloading, { p: pct });
  if (job.phase === "transcribing") {
    const eta = job.etaSeconds != null ? ` · ${fill(t.genEta, { t: num(formatEta(job.etaSeconds)) })}` : "";
    return fill(t.genTranscribing, { p: pct }) + eta;
  }
  return fill(t.genDecoding, { p: pct });
}
