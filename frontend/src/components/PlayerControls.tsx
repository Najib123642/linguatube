import { useI18n } from "../contexts/I18nContext";

interface Props {
  hasSubtitles: boolean;
  loop: boolean;
  autoPause: boolean;
  isFull: boolean;
  onPrev: () => void;
  onRepeat: () => void;
  onNext: () => void;
  onToggleLoop: () => void;
  onToggleAutoPause: () => void;
  onToggleFull: () => void;
}

/** Practice controls under the video: sentence navigation, loop, auto-pause, fullscreen. */
export default function PlayerControls({
  hasSubtitles, loop, autoPause, isFull,
  onPrev, onRepeat, onNext, onToggleLoop, onToggleAutoPause, onToggleFull,
}: Props) {
  const { t } = useI18n();
  const nav = hasSubtitles;

  return (
    <div className="player-controls" role="toolbar" aria-label={t.practice}>
      {nav && (
        <>
          <button className="player-controls__btn" onClick={onPrev} aria-label={t.prevLine} title={t.prevLine}>
            <span aria-hidden="true">⏮</span><span className="player-controls__text">{t.prevLine}</span>
          </button>
          <button className="player-controls__btn" onClick={onRepeat} aria-label={t.repeatLine} title={t.repeatLine}>
            <span aria-hidden="true">↻</span><span className="player-controls__text">{t.repeatLine}</span>
          </button>
          <button className="player-controls__btn" onClick={onNext} aria-label={t.nextLine} title={t.nextLine}>
            <span aria-hidden="true">⏭</span><span className="player-controls__text">{t.nextLine}</span>
          </button>
          <button
            className={`player-controls__btn${loop ? " player-controls__btn--on" : ""}`}
            onClick={onToggleLoop}
            aria-pressed={loop}
            title={t.loopLine}
          >
            <span aria-hidden="true">🔁</span><span className="player-controls__text">{t.loopLine}</span>
          </button>
          <button
            className={`player-controls__btn${autoPause ? " player-controls__btn--on" : ""}`}
            onClick={onToggleAutoPause}
            aria-pressed={autoPause}
            title={t.autoPause}
          >
            <span aria-hidden="true">⏸</span><span className="player-controls__text">{t.autoPause}</span>
          </button>
        </>
      )}
      <button
        className="player-controls__btn player-controls__btn--end"
        onClick={onToggleFull}
        aria-label={isFull ? t.exitFullscreen : t.fullscreen}
        title={isFull ? t.exitFullscreen : t.fullscreen}
      >
        <span aria-hidden="true">{isFull ? "⤡" : "⛶"}</span>
        <span className="player-controls__text">{isFull ? t.exitFullscreen : t.fullscreen}</span>
      </button>
    </div>
  );
}
