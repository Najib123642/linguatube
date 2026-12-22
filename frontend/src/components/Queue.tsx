import { useEffect, useRef, useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { defaultQuality, type WhisperQuality } from "../whisper";
import { enqueue, getFile, hasFile, removeJob, stopJob, clearFinished, useJobs, type Job } from "../jobs";
import { formatEta, formatTime } from "../utils";

const MAX_BYTES = 8 * 1024 * 1024 * 1024;
const MAX_PHONE_BYTES = 4 * 1024 * 1024 * 1024;
const phone = () => {
  try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; }
};
const fileId = (f: File) => `local:${f.name}:${f.size}:${f.lastModified}`;
const isActive = (j: Job) => j.status === "running" || j.status === "queued";

/** One-line summary under the address bar while subtitles are being made in the background. */
export function JobsStrip({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  const jobs = useJobs();
  const active = jobs.filter(isActive);
  if (active.length === 0) return null;
  const run = active.find((j) => j.status === "running") ?? active[0];
  const pct = Math.round(run.progress * 100);
  return (
    <button className="jobs-strip" onClick={onOpen} aria-label={t.queueTitle}>
      <span className="jobs-strip__dot" aria-hidden="true" />
      <span className="jobs-strip__text" dir="auto">
        {t.queueWorking} · {run.title} {run.status === "running" && run.phase === "transcribing" ? `${pct}%` : ""}
        {active.length > 1 ? ` (+${active.length - 1})` : ""}
      </span>
    </button>
  );
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onOpenVideo: (id: string) => void;
}

/** Pick several videos, leave the app open, and find every one of them ready later. */
export default function Queue({ isOpen, onClose, onOpenVideo }: Props) {
  const { t } = useI18n();
  const jobs = useJobs();
  const fileRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [quality, setQuality] = useState<WhisperQuality>(defaultQuality);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = "";
    let added = 0, had = 0, big = 0;
    const limit = phone() ? MAX_PHONE_BYTES : MAX_BYTES;
    for (const f of list) {
      if (f.size > limit) { big++; continue; }
      if (enqueue(fileId(f), f, { quality })) added++;
      else had++;
    }
    setNote([added && `${t.queueAdded}: ${added}`, had && `${t.queueHad}: ${had}`, big && `${t.queueTooBig}: ${big}`].filter(Boolean).join(" · ") || null);
  };

  const label = (j: Job) => {
    switch (j.status) {
      case "running": {
        const pct = Math.round(j.progress * 100);
        if (j.phase === "downloading") return `${t.genDownloading} ${pct}%`;
        if (j.phase === "decoding") return j.engine ? t.genEngine : t.genDecoding;
        if (!j.total) return t.genTranscribing;
        return `${formatTime(j.doneUntil)} / ${formatTime(j.total)} (${pct}%)${j.etaSeconds != null ? ` · ${t.genEta} ${formatEta(j.etaSeconds)}` : ""}`;
      }
      case "queued": return t.queueWaiting;
      case "stopped": return `${t.queueStopped}${j.total ? ` · ${Math.round((j.doneUntil / j.total) * 100)}%` : ""}`;
      case "needs-file": return t.queueNeedsFile;
      case "done": return t.queueDone;
      case "error": return j.error === "pick-track" ? t.trackNeedChoice : j.error === "empty" ? t.genEmpty : j.error === "storage" ? t.storageFull : j.error === "decode" ? t.genErrDecode : j.error === "no-audio" ? t.genErrNoAudio : t.genErrModel;
    }
  };

  const hasFinished = jobs.some((j) => j.status === "done" || j.status === "error");

  return (
    <>
      <div className="library__overlay" onClick={onClose} role="presentation" />
      <aside className="library" role="dialog" aria-modal="true" aria-label={t.queueTitle}>
        <div className="library__handle" />
        <div className="library__header">
          <h2 className="library__title">{t.queueTitle}</h2>
          <div className="library__header-right">
            {hasFinished && <button className="library__link-danger queue__clear" onClick={clearFinished}>{t.queueClear}</button>}
            <button ref={closeRef} className="library__close" onClick={onClose} aria-label="Close">{"✕"}</button>
          </div>
        </div>

        <div className="queue__intro">
          <p className="queue__hint">{t.queueHint}</p>
          <div className="queue__chips" role="radiogroup" aria-label={t.genQuality}>
            {(["fast", "accurate", "best"] as const).map((q) => (
              <button key={q} role="radio" aria-checked={quality === q}
                className={`transcript-helper__chip${quality === q ? " transcript-helper__chip--on" : ""}`}
                onClick={() => setQuality(q)}>
                {q === "fast" ? t.genFast : q === "best" ? t.genBest : t.genAccurate}
              </button>
            ))}
          </div>
          <button className="library__btn library__btn--primary queue__add" onClick={() => fileRef.current?.click()}>
            {t.queueAdd}
          </button>
          <input ref={fileRef} type="file" accept="video/*,audio/*" multiple hidden onChange={onPick} />
          {note && <div className="queue__note" role="status">{note}</div>}
        </div>

        <div className="library__list">
          {jobs.length === 0 ? (
            <div className="library__empty"><div className="library__empty-title">{t.queueEmpty}</div></div>
          ) : (
            jobs.map((j) => (
              <div key={j.id} className="library__card">
                <div className="library__info">
                  <div className="library__name" dir="auto">{j.title}</div>
                  <div className={`library__meta${j.status === "error" ? " queue__err" : ""}`}>{label(j)}</div>
                  {(j.status === "running" || j.status === "stopped" || j.status === "queued") && (
                    <div className="partial-banner__bar" aria-hidden="true">
                      <div className="partial-banner__fill" style={{ width: `${Math.round(j.progress * 100)}%` }} />
                    </div>
                  )}
                </div>
                <div className="library__row">
                  {j.status === "done" && (
                    <button className="library__btn library__btn--primary" onClick={() => { onClose(); onOpenVideo(j.id); }}>{t.openVideo}</button>
                  )}
                  {(j.status === "stopped" || (j.status === "error" && j.error !== "empty")) && hasFile(j.id) && (
                    <button className="library__btn library__btn--primary" onClick={() => { const f = getFile(j.id); if (f) enqueue(j.id, f); }}>{t.partialContinue}</button>
                  )}
                  {j.status === "needs-file" && (
                    <button className="library__btn library__btn--primary" onClick={() => { onClose(); onOpenVideo(j.id); }}>{t.queuePickFile}</button>
                  )}
                  {isActive(j) && <button className="library__btn" onClick={() => stopJob(j.id)}>{t.cancel}</button>}
                  {!isActive(j) && <button className="library__btn library__btn--ghost-danger" onClick={() => removeJob(j.id)}>{t.delete}</button>}
                </div>
              </div>
            ))
          )}
        </div>
        <div className="library__footer">{t.queueFooter}</div>
      </aside>
    </>
  );
}
