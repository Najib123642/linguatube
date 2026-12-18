import { useI18n } from "../contexts/I18nContext";
import { formatTime, formatEta } from "../utils";
import type { WhisperState } from "../whisper";

interface Props {
  partial: { doneUntil: number; total: number };
  state: WhisperState;
  onContinue: () => void;
  onStop: () => void;
  onSeek: (t: number) => void;
}

/** Shown while a long movie is still being turned into subtitles (or was stopped half way). */
export default function PartialBanner({ partial, state, onContinue, onStop, onSeek }: Props) {
  const { t } = useI18n();
  const running = state.phase !== "idle" && state.phase !== "error";
  const pct = partial.total > 0 ? Math.min(100, Math.round((partial.doneUntil / partial.total) * 100)) : 0;
  const finished = partial.total > 0 && partial.doneUntil >= partial.total - 1;
  if (finished) return null;

  return (
    <div className="partial-banner" role="status" aria-live="polite">
      <div className="partial-banner__text">
        {state.queued > 0 ? `${t.genQueued} ${state.queued}` : running ? t.partialRunning : t.partialStopped}
        {" · "}
        {formatTime(partial.doneUntil)} / {formatTime(partial.total)} ({pct}%)
        {running && state.etaSeconds != null ? ` · ${t.genEta} ${formatEta(state.etaSeconds)}` : ""}
      </div>
      <div className="partial-banner__bar" aria-hidden="true">
        <div className="partial-banner__fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="partial-banner__row">
        {running ? (
          <>
            <span className="partial-banner__hint">{t.genKeepOpen}</span>
            <button className="transcript-panel__tool" onClick={onStop}>{t.cancel}</button>
          </>
        ) : (
          <>
            <button className="transcript-panel__tool" onClick={onContinue}>{t.partialContinue}</button>
            <button className="transcript-panel__tool" onClick={() => onSeek(Math.max(0, partial.doneUntil - 5))}>{t.partialJump}</button>
          </>
        )}
      </div>
      {state.phase === "error" && (
        <div className="transcript-helper__error" role="alert">
          {state.error === "decode" ? t.genErrDecode : state.error === "storage" ? t.storageFull : t.genErrModel}
        </div>
      )}
    </div>
  );
}
