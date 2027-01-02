import type { TranscriptItem } from "../types";
import { useEffect, useRef, useState } from "react";
import { useBookmarks } from "../contexts/BookmarkContext";
import { useI18n } from "../contexts/I18nContext";
import { speak, ttsSupported } from "../tts";
import { useWordInfo } from "../useWordInfo";
import { Sheet } from "../ui/kit";
import Icon from "../ui/Icon";
import { splitWords, unspaced } from "../utils";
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
  /** The subtitle was heard wrong: keep what the person typed. */
  onEdit: (line: number, text: string) => void;
  /** The pill's pencil: typing needs the upright screen, with room for the keyboard. */
  onFix: () => void;
  /** Open with the editor already showing. */
  fixNow?: boolean;
  onClose: () => void;
}

export default function WordSheet({ tap, item, sentenceTranslation, targetLang, sourceLang, videoId, variant, onEdit, onFix, fixNow, onClose }: Props) {
  const { t } = useI18n();
  const { addBookmark, removeBookmark, isBookmarked } = useBookmarks();
  const { result, wordError, sentTr, sentError, defs } = useWordInfo(tap.word, item.text, sentenceTranslation, targetLang, sourceLang);
  const saved = isBookmarked(tap.word, videoId);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const [draft, setDraft] = useState<string | null>(fixNow ? item.text : null);
  const at = useRef(`${tap.line}:${tap.index}`);
  useEffect(() => {
    if (at.current === `${tap.line}:${tap.index}`) return;
    at.current = `${tap.line}:${tap.index}`;
    setDraft(null);
  }, [tap.line, tap.index]);

  const saveLine = () => {
    const text = (draft ?? "").replace(/\s+/g, " ").trim();
    if (text && text !== item.text) onEdit(tap.line, text);
    setDraft(null);
  };
  const pencil = (
    <button type="button" className="ib pen" onClick={() => (variant === "pill" ? onFix() : setDraft(item.text))} aria-label={t.fixLine} title={t.fixLine}>
      <Icon name="pencil" size={17} />
    </button>
  );
  const editor = (
    <div className="fix">
      <textarea value={draft ?? ""} dir="auto" rows={3} autoFocus aria-label={t.fixLine} onChange={(e) => setDraft(e.target.value)} />
      <div className="two">
        <button type="button" className="black" onClick={saveLine} disabled={!draft?.trim()}>{t.editSave}</button>
        <button type="button" className="soft" onClick={() => setDraft(null)}>{t.libCancel}</button>
      </div>
    </div>
  );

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
        {pencil}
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
      {draft !== null ? (
        editor
      ) : (
        <div className="bubble">
          <div className="en" dir="auto">
            {splitWords(item.text).map((w, i) => (
              <span key={i}>{i === tap.index ? <mark>{w}</mark> : w}{unspaced(w) ? "" : " "}</span>
            ))}
          </div>
          {targetLang !== sourceLang && (
            <div className="tr" dir="auto">{sentTr ?? (sentError ? (offline ? t.offlineSentence : t.translationError) : t.translating)}</div>
          )}
          {pencil}
        </div>
      )}
      {save}
    </Sheet>
  );
}
