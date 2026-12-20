import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TranslationResult } from "../types";
import { RTL_LANGS } from "../types";
import { translateWord, translateSentence, fetchDefinition, type Definition } from "../api";
import { speak, ttsSupported } from "../tts";
import { useBookmarks } from "../contexts/BookmarkContext";
import { useI18n } from "../contexts/I18nContext";

interface Props {
  word: string;
  wordIndex: number;
  sentence: string;
  /** Translation of the whole line if it is already known. */
  sentenceTranslation?: string;
  targetLang: string;
  anchorRect: DOMRect;
  videoId: string;
  videoTime: number;
  onClose: () => void;
}

const STOP = new Set(["را", "به", "از", "در", "که", "و", "با", "این", "آن", "برای", "یک", "هم", "تا", "بر"]);

/** Split `text` into parts and flag those that contain the word translation. */
function highlightTranslation(text: string, translated: string | undefined) {
  if (!translated) return [{ t: text, hit: false }];
  const clean = translated.replace(/[.,!?؟،"()]/g, "").trim();
  if (!clean) return [{ t: text, hit: false }];

  // 1) the whole translation appears in the sentence
  const whole = text.indexOf(clean);
  if (whole >= 0) {
    return [
      { t: text.slice(0, whole), hit: false },
      { t: clean, hit: true },
      { t: text.slice(whole + clean.length), hit: false },
    ];
  }
  // 2) one meaningful token of it appears (Persian inflection often changes the ending)
  const tokens = clean.split(/\s+/).filter((x) => x.length >= 3 && !STOP.has(x));
  for (const tok of tokens) {
    const i = text.indexOf(tok);
    if (i >= 0) {
      // extend to the end of the word in the sentence
      let end = i + tok.length;
      while (end < text.length && !/[\s.,!?؟،"()]/.test(text[end])) end++;
      return [
        { t: text.slice(0, i), hit: false },
        { t: text.slice(i, end), hit: true },
        { t: text.slice(end), hit: false },
      ];
    }
  }
  return [{ t: text, hit: false }];
}

export default function WordPopup({
  word,
  wordIndex,
  sentence,
  sentenceTranslation,
  targetLang,
  anchorRect,
  videoId,
  videoTime,
  onClose,
}: Props) {
  const { t } = useI18n();
  const { addBookmark, removeBookmark, isBookmarked } = useBookmarks();
  const popupRef = useRef<HTMLDivElement>(null);

  const cleanWord = word.replace(/[^\w'-]/g, "");
  const isRtl = RTL_LANGS.has(targetLang);
  const isMobile = useMemo(() => window.matchMedia("(max-width: 767px)").matches, []);

  const [result, setResult] = useState<TranslationResult | null>(null);
  const [wordError, setWordError] = useState(false);
  const [sentTr, setSentTr] = useState<string | undefined>(sentenceTranslation);
  const [sentError, setSentError] = useState(false);

  // translate the word
  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setWordError(false);
    translateWord(cleanWord, targetLang)
      .then((r) => {
        if (cancelled) return;
        setResult(r);
      })
      .catch(() => !cancelled && setWordError(true));
    return () => {
      cancelled = true;
    };
  }, [cleanWord, targetLang]);

  // English meaning + example (best effort)
  const [defs, setDefs] = useState<Definition[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setDefs(null);
    if (cleanWord.length > 1) {
      fetchDefinition(cleanWord)
        .then((d) => !cancelled && setDefs(d))
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [cleanWord]);

  // use the known line translation, otherwise fetch it
  useEffect(() => {
    if (sentenceTranslation) {
      setSentTr(sentenceTranslation);
      setSentError(false);
      return;
    }
    let cancelled = false;
    setSentTr(undefined);
    setSentError(false);
    translateSentence(sentence, targetLang)
      .then((r) => !cancelled && setSentTr(r))
      .catch(() => !cancelled && setSentError(true));
    return () => {
      cancelled = true;
    };
  }, [sentence, sentenceTranslation, targetLang]);

  // dismiss on outside press / Escape / scrolling the page (anchored mode)
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (popupRef.current?.contains(target) || target.closest?.(".word")) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onScroll = (e: Event) => {
      if (!isMobile && !popupRef.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose, isMobile]);

  const words = useMemo(() => sentence.split(/\s+/).filter(Boolean), [sentence]);
  const parts = useMemo(() => highlightTranslation(sentTr ?? "", result?.translated), [sentTr, result]);
  const bookmarked = isBookmarked(cleanWord, videoId);

  // anchored position (desktop)
  const style: React.CSSProperties | undefined = (() => {
    if (isMobile) return undefined;
    const x = anchorRect.left + anchorRect.width / 2;
    const placeBelow = anchorRect.top < 300;
    return {
      left: Math.max(170, Math.min(x, window.innerWidth - 170)),
      top: placeBelow ? anchorRect.bottom + 8 : anchorRect.top - 8,
      transform: placeBelow ? "translate(-50%, 0)" : "translate(-50%, -100%)",
    };
  })();

  const trStyle: React.CSSProperties = isRtl
    ? { direction: "rtl", textAlign: "right", fontFamily: "'Vazirmatn', sans-serif" }
    : { direction: "ltr", textAlign: "left" };

  const handleBookmark = () => {
    if (!cleanWord || !result) return;
    if (bookmarked) {
      removeBookmark(cleanWord, videoId);
      return;
    }
    addBookmark({
      word: cleanWord,
      translation: result.translated,
      targetLang,
      videoId,
      videoTime,
      timestamp: Date.now(),
      sentence,
      sentenceTranslation: sentTr,
    });
  };

  return createPortal(
    <div
      ref={popupRef}
      className={`word-popup${isMobile ? " word-popup--sheet" : ""}`}
      style={style}
      role="dialog"
      aria-label={cleanWord}
    >
      <button className="word-popup__close" onClick={onClose} aria-label="Close">
        {"✕"}
      </button>

      <div className="word-popup__head">
        <span className="word-popup__english">{cleanWord}</span>
        {ttsSupported() && (
          <button className="word-popup__speak" onClick={() => speak(cleanWord, 0.8)} aria-label={`${t.speakWord}: ${cleanWord}`} title={t.speakWord}>
            {"🔊"}
          </button>
        )}
        {result && (
          <>
            <span className="word-popup__arrow" aria-hidden="true">{"→"}</span>
            <span className="word-popup__translation" style={trStyle}>{result.translated}</span>
          </>
        )}
        {!result && !wordError && <span className="word-popup__loading">{t.translating}</span>}
      </div>
      {result?.offline && <div className="word-popup__offline">{t.offlineDict}</div>}
      {result?.pronunciation && <div className="word-popup__pron" dir="ltr">{result.pronunciation}</div>}
      {wordError && <div className="word-popup__loading" role="alert">{typeof navigator !== "undefined" && navigator.onLine === false ? t.offlineNoWord : t.translationError}</div>}

      {defs && defs.length > 0 && (
        <div className="word-popup__defs" dir="ltr">
          {defs.slice(0, 2).map((d, i) => (
            <div key={i} className="word-popup__def">
              {d.pos && <span className="word-popup__pos">{d.pos}</span>} {d.definition}
              {d.example && <div className="word-popup__ex">“{d.example}”</div>}
            </div>
          ))}
        </div>
      )}

      <div className="word-popup__divider" />

      <div className="word-popup__label">
        {t.inSentence}
        {ttsSupported() && (
          <button className="word-popup__speak word-popup__speak--sm" onClick={() => speak(sentence)} aria-label={t.speakSentence} title={t.speakSentence}>
            {"🔊"}
          </button>
        )}
      </div>
      <div className="word-popup__sentence" dir="ltr">
        {words.map((w, i) => (
          <span key={i}>
            {i === wordIndex ? <mark className="word-popup__mark">{w}</mark> : w}{" "}
          </span>
        ))}
      </div>
      <div className="word-popup__sentence word-popup__sentence--tr" style={trStyle} dir="auto">
        {sentError ? (
          <span className="word-popup__loading" role="alert">{typeof navigator !== "undefined" && navigator.onLine === false ? t.offlineSentence : t.translationError}</span>
        ) : sentTr ? (
          parts.map((p, i) =>
            p.hit ? <mark key={i} className="word-popup__mark word-popup__mark--tr">{p.t}</mark> : <span key={i}>{p.t}</span>,
          )
        ) : (
          <span className="word-popup__loading">{t.translating}</span>
        )}
      </div>

      {result && (
        <button
          className={`word-popup__save-btn${bookmarked ? " word-popup__save-btn--saved" : ""}`}
          onClick={handleBookmark}
          aria-label={bookmarked ? `${cleanWord} ${t.saved}` : `${t.saveWord} ${cleanWord}`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill={bookmarked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
          {bookmarked ? t.saved : t.saveWord}
        </button>
      )}
    </div>,
    document.body,
  );
}
