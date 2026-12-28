import type { TranscriptItem } from "../types";
import { useBookmarks } from "../contexts/BookmarkContext";
import { useI18n } from "../contexts/I18nContext";
import { speak, ttsSupported } from "../tts";
import { useWordInfo } from "../useWordInfo";
import { Sheet } from "../ui/kit";
import Icon from "../ui/Icon";
import type { WordTap } from "./Feed";

interface Props {
  tap: WordTap;
  item: TranscriptItem;
  sentenceTranslation?: string;
  targetLang: string;
  sourceLang: string;
  videoId: string;
  /** "pill" is the small card used in full screen. */
  variant: "sheet" | "pill";
  onClose: () => void;
}

export default function WordSheet({ tap, item, sentenceTranslation, targetLang, sourceLang, videoId, variant, onClose }: Props) {
  const { t } = useI18n();
  const { addBookmark, removeBookmark, isBookmarked } = useBookmarks();
  const { result, wordError, sentTr, sentError, defs } = useWordInfo(tap.word, item.text, sentenceTranslation, targetLang, sourceLang);
  const saved = isBookmarked(tap.word, videoId);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  const toggleSave = () => {
    if (saved) return removeBookmark(tap.word, videoId);
    if (!result) return;
    addBookmark({
      word: tap.word,
      translation: result.translated,
      targetLang,
      videoId,
      videoTime: item.start,
      timestamp: Date.now(),
      sentence: item.text,
      sentenceTranslation: sentTr,
    });
  };

  const meaning = result ? result.translated : wordError ? (offline ? t.offlineNoWord : t.translationError) : t.translating;
  const speakButton = ttsSupported() && (
    <button type="button" className="ib" onClick={() => speak(tap.word, 0.8, sourceLang)} aria-label={`${t.speakWord}: ${tap.word}`}>
      <Icon name="volume-2" size={20} />
    </button>
  );
  const save = (
    <button type="button" className="black" onClick={toggleSave} disabled={!result && !saved} aria-pressed={saved}>
      {saved && <Icon name="check" size={16} weight={2.6} />}
      {saved ? t.saved : t.saveWord}
    </button>
  );

  if (variant === "pill") {
    return (
      <div className="fword" role="dialog" aria-label={tap.word}>
        <bdi className="fword-w">{tap.word}</bdi>
        <span dir="auto">{meaning}</span>
        {speakButton}
        {save}
        <button type="button" className="ib" onClick={onClose} aria-label={t.close}>
          <Icon name="x" size={18} />
        </button>
      </div>
    );
  }

  return (
    <Sheet open onClose={onClose}>
      <div className="wordtop">
        <h3 dir="auto">{tap.word}</h3>
        {speakButton}
      </div>
      <p className="mean" dir="auto" role={wordError ? "alert" : undefined}>{meaning}</p>
      {result?.pronunciation && <p className="hint center" dir="ltr">{result.pronunciation}</p>}
      {result?.offline && <p className="hint center">{t.offlineDict}</p>}
      {defs && defs.length > 0 && (
        <div className="defs" dir="ltr">
          {defs.slice(0, 2).map((d, i) => (
            <p key={i}>
              {d.pos && <em>{d.pos}</em>} {d.definition}
              {d.example && <small>“{d.example}”</small>}
            </p>
          ))}
        </div>
      )}
      <div className="bubble">
        <div className="en" dir="auto">
          {item.text.split(/\s+/).filter(Boolean).map((w, i) => (
            <span key={i}>{i === tap.index ? <mark>{w}</mark> : w} </span>
          ))}
        </div>
        <div className="tr" dir="auto">{sentTr ?? (sentError ? (offline ? t.offlineSentence : t.translationError) : t.translating)}</div>
      </div>
      {save}
    </Sheet>
  );
}
