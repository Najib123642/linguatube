import { useRef, useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { defaultQuality, type WhisperQuality, type WhisperState } from "../whisper";
import { formatEta } from "../utils";

interface Props {
  /** "local": file from gallery, can be transcribed. "youtube": caption fetch failed/loading. */
  kind: "local" | "youtube";
  loading: boolean;
  /** Error key/message for the YouTube fetch (already user-facing). */
  fetchError: string | null;
  whisper: WhisperState;
  /** The video has several audio languages and none is English: choose one first. */
  needsTrackChoice?: boolean;
  onGenerate: (quality: WhisperQuality) => void;
  onCancel: () => void;
  onImportText: (text: string) => boolean;
  onImportFile: (file: File) => Promise<boolean>;
}

export default function TranscriptHelper({
  kind,
  loading,
  fetchError,
  whisper,
  needsTrackChoice,
  onGenerate,
  onCancel,
  onImportText,
  onImportFile,
}: Props) {
  const { t } = useI18n();
  const [pasted, setPasted] = useState("");
  const [importError, setImportError] = useState(false);
  const [quality, setQuality] = useState<WhisperQuality>(defaultQuality);
  const fileRef = useRef<HTMLInputElement>(null);

  const busy = whisper.phase !== "idle" && whisper.phase !== "error";
  const pct = Math.round(whisper.progress * 100);

  const handlePaste = () => {
    const ok = onImportText(pasted);
    setImportError(!ok);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setImportError(!(await onImportFile(f)));
  };

  if (kind === "youtube" && loading) {
    return (
      <section className="transcript-helper" aria-live="polite">
        <div className="transcript-helper__title">{t.loadingTranscript}</div>
        <div className="skeleton-container" role="status">
          <div className="skeleton-line skeleton-line--wide" />
          <div className="skeleton-line skeleton-line--medium" />
          <div className="skeleton-line skeleton-line--narrow" />
        </div>
      </section>
    );
  }

  return (
    <section className="transcript-helper">
      {kind === "local" && (
        <div className="transcript-helper__block">
          <div className="transcript-helper__title">{t.genTitle}</div>
          <p className="transcript-helper__hint">{t.genHint}</p>

          {busy ? (
            <>
              <div
                className="transcript-helper__bar"
                role="progressbar"
                aria-valuenow={whisper.phase === "decoding" ? undefined : pct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`transcript-helper__bar-fill${whisper.phase === "decoding" ? " transcript-helper__bar-fill--indeterminate" : ""}`}
                  style={whisper.phase === "decoding" ? undefined : { width: `${pct}%` }}
                />
              </div>
              <div className="transcript-helper__status">
                {whisper.queued > 0 && `${t.genQueued} ${whisper.queued}`}
                {whisper.queued === 0 && whisper.phase === "decoding" && (whisper.engine ? t.genEngine : t.genDecoding)}
                {whisper.phase === "downloading" && `${t.genDownloading} ${pct}%`}
                {whisper.phase === "transcribing" && `${t.genTranscribing} ${pct}%${whisper.etaSeconds != null ? ` · ${t.genEta} ${formatEta(whisper.etaSeconds)}` : ""}`}
              </div>
              <div className="transcript-helper__hint">{t.genKeepOpen}</div>
              <button className="transcript-helper__btn transcript-helper__btn--ghost" onClick={onCancel}>
                {t.cancel}
              </button>
            </>
          ) : (
            <>
              <div className="transcript-helper__row" role="radiogroup" aria-label={t.genQuality}>
                {(["fast", "accurate", "best"] as const).map((q) => (
                  <button
                    key={q}
                    role="radio"
                    aria-checked={quality === q}
                    className={`transcript-helper__chip${quality === q ? " transcript-helper__chip--on" : ""}`}
                    onClick={() => setQuality(q)}
                  >
                    {q === "fast" ? t.genFast : q === "best" ? t.genBest : t.genAccurate}
                  </button>
                ))}
              </div>
              <button className="transcript-helper__btn" disabled={needsTrackChoice} onClick={() => onGenerate(quality)}>
                {t.genButton}
              </button>
            </>
          )}

          {kind === "local" && fetchError && (
            <div className="transcript-helper__error" role="alert">
              {fetchError}
            </div>
          )}

          {whisper.phase === "error" && (
            <div className="transcript-helper__error" role="alert">
              {whisper.error === "pick-track" ? t.trackNeedChoice : whisper.error === "decode" ? t.genErrDecode : whisper.error === "no-audio" ? t.genErrNoAudio : whisper.error === "storage" ? t.storageFull : whisper.error === "empty" ? t.genEmpty : t.genErrModel}
            </div>
          )}
        </div>
      )}

      {kind === "youtube" && fetchError && (
        <div className="transcript-helper__block">
          <div className="transcript-helper__title">{t.ytFailedTitle}</div>
          <p className="transcript-helper__hint">{fetchError}</p>
          <p className="transcript-helper__hint">{t.ytFailedHow}</p>
        </div>
      )}

      <div className="transcript-helper__block">
        <div className="transcript-helper__title">{t.importTitle}</div>
        <p className="transcript-helper__hint">{t.importHint}</p>
        <textarea
          className="transcript-helper__textarea"
          value={pasted}
          onChange={(e) => {
            setPasted(e.target.value);
            setImportError(false);
          }}
          placeholder={"0:00\nHello everyone\n0:04\nwelcome back"}
          rows={5}
          dir="ltr"
          aria-label={t.importTitle}
        />
        <div className="transcript-helper__row">
          <button className="transcript-helper__btn" onClick={handlePaste} disabled={!pasted.trim()}>
            {t.importUse}
          </button>
          <button
            className="transcript-helper__btn transcript-helper__btn--ghost"
            onClick={() => fileRef.current?.click()}
          >
            {t.importFile}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".srt,.vtt,.txt,text/plain,text/vtt"
            hidden
            onChange={handleFile}
          />
        </div>
        {importError && (
          <div className="transcript-helper__error" role="alert">
            {t.importError}
          </div>
        )}
      </div>
    </section>
  );
}
