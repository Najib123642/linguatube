import { useI18n } from "../contexts/I18nContext";
import type { AudioTrackInfo } from "../audio/ffmpegExtract";

const NAMES: Record<string, string> = {
  eng: "English", en: "English", per: "Persian (فارسی)", fas: "Persian (فارسی)", fa: "Persian (فارسی)", pes: "Persian (فارسی)",
  prs: "Dari (دری)", pus: "Pashto (پښتو)", ara: "Arabic", fre: "French", fra: "French", ger: "German", deu: "German",
  spa: "Spanish", rus: "Russian", tur: "Turkish", hin: "Hindi", urd: "Urdu", zho: "Chinese", chi: "Chinese",
  jpn: "Japanese", kor: "Korean", ita: "Italian", por: "Portuguese", uzb: "Uzbek",
};

export function trackLabel(t: AudioTrackInfo, n: number): string {
  const lang = NAMES[t.lang] ?? (t.lang ? t.lang.toUpperCase() : "");
  const title = t.title && !new RegExp(lang.split(" ")[0] || "^$", "i").test(t.title) ? t.title : "";
  return [`${n}.`, lang || `Track ${n}`, title && `· ${title}`].filter(Boolean).join(" ");
}

interface Props {
  tracks: AudioTrackInfo[];
  current: number;
  onSelect: (n: number) => void;
  progress: number | null;
  failed: boolean;
  needsChoice: boolean;
  hasSubtitles: boolean;
}

/** "Audio language" chips. Only shown when the video really has several audio tracks. */
export default function AudioTrackPicker({ tracks, current, onSelect, progress, failed, needsChoice, hasSubtitles }: Props) {
  const { t } = useI18n();
  if (tracks.length < 2) return null;
  return (
    <div className={`audio-picker${needsChoice ? " audio-picker--alert" : ""}`}>
      <div className="audio-picker__title">{t.trackTitle}</div>
      <div className="audio-picker__chips" role="radiogroup" aria-label={t.trackTitle}>
        {tracks.map((tr, i) => (
          <button
            key={tr.index}
            role="radio"
            aria-checked={current === tr.index}
            className={`transcript-helper__chip${current === tr.index ? " transcript-helper__chip--on" : ""}`}
            onClick={() => onSelect(tr.index)}
            dir="auto"
          >
            {trackLabel(tr, i + 1)}
          </button>
        ))}
      </div>
      {progress !== null && (
        <div className="audio-picker__status" role="status">
          {t.trackPreparing} {Math.round(progress * 100)}%
          <div className="partial-banner__bar" aria-hidden="true"><div className="partial-banner__fill" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
        </div>
      )}
      {failed && <div className="audio-picker__status queue__err" role="status">{t.trackFailed}</div>}
      {needsChoice && <div className="audio-picker__status" role="status">{t.trackNeedChoice}</div>}
      {hasSubtitles && !needsChoice && <div className="audio-picker__hint">{t.trackSubsHint}</div>}
    </div>
  );
}
