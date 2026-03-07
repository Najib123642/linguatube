import { useState, useRef, useEffect, useCallback, memo } from "react";
import type { TranslationResult } from "../types";
import { translateWord } from "../api";
import { useBookmarks } from "../contexts/BookmarkContext";
import { useProgress } from "../contexts/ProgressContext";
import { useI18n } from "../contexts/I18nContext";

interface Props {
  word: string;
  isActive: boolean;
  targetLang: string;
  videoId: string;
  videoTime: number;
}

const RTL_LANGS = new Set(["fa", "ar"]);

function clampPopupPosition(
  anchorRect: DOMRect,
): { x: number; y: number; placeBelow: boolean } {
  const x = anchorRect.left + anchorRect.width / 2;
  const y = anchorRect.top - 8;
  const placeBelow = y < 120;
  return {
    x: Math.max(130, Math.min(x, window.innerWidth - 130)),
    y: placeBelow ? anchorRect.bottom + 8 : y,
    placeBelow,
  };
}

function TranscriptWord({
  word,
  isActive,
  targetLang,
  videoId,
  videoTime,
}: Props) {
  const [showPopup, setShowPopup] = useState(false);
  const [popupPos, setPopupPos] = useState({ x: 0, y: 0, placeBelow: false });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [error, setError] = useState(false);

  const popupRef = useRef<HTMLDivElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);

  const { addBookmark, isBookmarked } = useBookmarks();
  const { markLearned } = useProgress();
  const { t } = useI18n();

  const cleanWord = word.replace(/[^\w'-]/g, "");
  const bookmarked = isBookmarked(cleanWord, videoId);
  const isTargetRtl = RTL_LANGS.has(targetLang);

  // Click-outside detection to dismiss popup
  useEffect(() => {
    if (!showPopup) return;

    function handleClickOutside(e: MouseEvent) {
      if (
        popupRef.current &&
        !popupRef.current.contains(e.target as Node) &&
        wordRef.current &&
        !wordRef.current.contains(e.target as Node)
      ) {
        setShowPopup(false);
      }
    }

    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") setShowPopup(false);
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [showPopup]);

  const openPopup = useCallback(
    (element: HTMLElement) => {
      if (!cleanWord) return;

      const rect = element.getBoundingClientRect();
      const pos = clampPopupPosition(rect);
      setPopupPos(pos);
      setShowPopup(true);
      setLoading(true);
      setResult(null);
      setError(false);

      translateWord(cleanWord, targetLang)
        .then((translationResult) => {
          setResult(translationResult);
          setLoading(false);
          markLearned(cleanWord);
        })
        .catch(() => {
          setError(true);
          setLoading(false);
        });
    },
    [cleanWord, targetLang, markLearned],
  );

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      openPopup(e.currentTarget as HTMLElement);
    },
    [openPopup],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openPopup(e.currentTarget as HTMLElement);
      } else if (e.key === "Escape") {
        setShowPopup(false);
      }
    },
    [openPopup],
  );

  const handleBookmark = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!cleanWord || !result) return;
      addBookmark({
        word: cleanWord,
        translation: result.translated,
        targetLang,
        videoId,
        videoTime,
        timestamp: Date.now(),
      });
    },
    [cleanWord, result, targetLang, videoId, videoTime, addBookmark],
  );

  const wordClasses = [
    "word",
    isActive ? "word--active" : "",
    bookmarked ? "word--bookmarked" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const translationStyle: React.CSSProperties = isTargetRtl
    ? { direction: "rtl", textAlign: "right", fontFamily: "'Vazirmatn', sans-serif" }
    : { direction: "ltr", textAlign: "left" };

  return (
    <>
      <span
        ref={wordRef}
        className={wordClasses}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        role="button"
        tabIndex={0}
        aria-label={`Translate: ${cleanWord}`}
      >
        {word}
      </span>{" "}
      {showPopup && (
        <div
          className="word-popup"
          ref={popupRef}
          style={{
            left: popupPos.x,
            top: popupPos.y,
            transform: popupPos.placeBelow
              ? "translate(-50%, 0)"
              : "translate(-50%, -100%)",
          }}
        >
          <div className="word-popup__english">{cleanWord}</div>
          {loading && <div className="word-popup__loading">{t.translating}</div>}
          {result && (
            <>
              <div className="word-popup__arrow" aria-hidden="true">{"\u2192"}</div>
              <div className="word-popup__translation" style={translationStyle}>
                {result.translated}
              </div>
            </>
          )}
          <div className="word-popup__divider" />
          {error && <div className="word-popup__loading" role="alert">{t.translationError}</div>}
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
        </div>
      )}
    </>
  );
}

export default memo(TranscriptWord, (prev, next) => {
  return (
    prev.isActive === next.isActive &&
    prev.word === next.word &&
    prev.targetLang === next.targetLang &&
    prev.videoId === next.videoId
  );
});
