import { useEffect, useRef, useCallback, useState } from "react";
import type { TranscriptItem } from "../types";
import { TRANSLATION_LANGS } from "../types";
import { useI18n } from "../contexts/I18nContext";
import { formatTime, findActiveSegment, findActiveWord } from "../utils";
import { toSrt, safeFileName } from "../srt";
import { parseClock } from "../subtitles";
import { downloadText } from "../storage";
import TranscriptWord, { type WordClick } from "./TranscriptWord";
import WordPopup from "./WordPopup";

interface Props {
  transcript: TranscriptItem[];
  currentTime: number;
  isPlaying: boolean;
  onSeek: (time: number) => void;
  targetLang: string;
  onTargetLangChange: (lang: string) => void;
  videoId: string;
  totalWords: number;
  syncOffset: number;
  lineTranslations: string[];
  showTranslation: boolean;
  onToggleTranslation: () => void;
  fileBase: string;
  onReplace: () => void;
  onEditLine: (index: number, text: string | null) => void;
  onRetime: (start: number, end: number) => void;
  onSetLineTime: (index: number, time: number, shiftRest: boolean) => void;
  onOpenFullText: () => void;
}

export default function TranscriptPanel({
  transcript,
  currentTime,
  isPlaying,
  onSeek,
  targetLang,
  onTargetLangChange,
  videoId,
  totalWords,
  syncOffset,
  lineTranslations,
  showTranslation,
  onToggleTranslation,
  fileBase,
  onReplace,
  onEditLine,
  onRetime,
  onSetLineTime,
  onOpenFullText,
}: Props) {
  const { t } = useI18n();
  const bodyRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLDivElement>(null);
  const frozenIndexRef = useRef(-1);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [popup, setPopup] = useState<WordClick | null>(null);
  const [query, setQuery] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [retimeOpen, setRetimeOpen] = useState(false);
  const [rtStart, setRtStart] = useState("");
  const [rtEnd, setRtEnd] = useState("");
  const q = query.trim().toLowerCase();
  const hasTr = lineTranslations.some(Boolean);
  const closePopup = useCallback(() => setPopup(null), []);

  const computedIndex = findActiveSegment(transcript, currentTime, syncOffset);

  // Keep the last line highlighted in gaps; also follow seeks while paused.
  if (computedIndex >= 0) frozenIndexRef.current = computedIndex;
  const activeIndex = isPlaying ? computedIndex : frozenIndexRef.current;

  useEffect(() => {
    if (activeLineRef.current && bodyRef.current) {
      const container = bodyRef.current;
      const line = activeLineRef.current;
      const cRect = container.getBoundingClientRect();
      const lRect = line.getBoundingClientRect();
      if (lRect.top < cRect.top || lRect.bottom > cRect.bottom) {
        line.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [activeIndex]);

  const handleLineClick = useCallback(
    (start: number) => {
      onSeek(start + syncOffset);
    },
    [onSeek, syncOffset],
  );

  const handleLangChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      onTargetLangChange(e.target.value);
    },
    [onTargetLangChange],
  );

  const handleScroll = useCallback(() => {
    if (bodyRef.current) {
      setShowScrollTop(bodyRef.current.scrollTop > 200);
    }
  }, []);

  const scrollToTop = useCallback(() => {
    bodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  return (
    <section className="transcript-panel" aria-label={t.transcript}>
      <div className="transcript-panel__header">
        <span className="transcript-panel__title">{t.transcript}</span>
        <div className="transcript-panel__header-right">
          <span className="transcript-panel__badge">{totalWords} {t.words}</span>
          <button
            className={`transcript-panel__toggle transcript-panel__toggle--tools${toolsOpen || query ? " transcript-panel__toggle--on" : ""}`}
            onClick={() => setToolsOpen((v) => !v)}
            aria-expanded={toolsOpen}
            aria-label={t.searchTranscript}
            title={t.searchTranscript}
          >
            {"🔍 ⋯"}
          </button>
          <button
            className={`transcript-panel__toggle${showTranslation ? " transcript-panel__toggle--on" : ""}`}
            onClick={onToggleTranslation}
            aria-pressed={showTranslation}
          >
            {t.lineTranslation}
          </button>
          <select
            className="transcript-panel__lang-select"
            value={targetLang}
            onChange={handleLangChange}
            aria-label="Target language"
          >
            {TRANSLATION_LANGS.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.labelNative}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className={`transcript-panel__tools${toolsOpen || query ? " transcript-panel__tools--open" : ""}`}>
        <input
          className="transcript-panel__search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchTranscript}
          aria-label={t.searchTranscript}
          dir="ltr"
        />
        <button
          className="transcript-panel__tool"
          onClick={() => downloadText(`${safeFileName(fileBase)}.srt`, toSrt(transcript), "application/x-subrip")}
          title={t.downloadSrt}
        >
          {t.downloadSrt}
        </button>
        {hasTr && (
          <button
            className="transcript-panel__tool"
            onClick={() => downloadText(`${safeFileName(fileBase)}-${targetLang}.srt`, toSrt(transcript, lineTranslations), "application/x-subrip")}
            title={t.downloadSrtTr}
          >
            {t.downloadSrtTr}
          </button>
        )}
        <button className="transcript-panel__tool" onClick={onOpenFullText} title={t.fullText}>
          {t.fullText}
        </button>
        <button
          className="transcript-panel__tool"
          onClick={() => {
            const last = transcript[transcript.length - 1];
            setRtStart(formatTime(transcript[0]?.start ?? 0));
            setRtEnd(formatTime(last ? last.start + last.duration : 0));
            setRetimeOpen((v) => !v);
          }}
          aria-expanded={retimeOpen}
        >
          {t.retime}
        </button>
        <button className="transcript-panel__tool transcript-panel__tool--danger" onClick={onReplace}>
          {t.replaceSubs}
        </button>
        {retimeOpen && (
          <div className="transcript-panel__retime">
            <span className="transcript-panel__retime-hint">{t.retimeHint}</span>
            <label>{t.retimeFrom}
              <input value={rtStart} onChange={(e) => setRtStart(e.target.value)} inputMode="numeric" dir="ltr" aria-label={t.retimeFrom} />
            </label>
            <label>{t.retimeTo}
              <input value={rtEnd} onChange={(e) => setRtEnd(e.target.value)} inputMode="numeric" dir="ltr" aria-label={t.retimeTo} />
            </label>
            <button
              className="transcript-panel__tool"
              onClick={() => {
                const a = parseClock(rtStart);
                const b = parseClock(rtEnd);
                if (Number.isFinite(a) && Number.isFinite(b) && b > a) { onRetime(a, b); setRetimeOpen(false); }
              }}
            >
              {t.retimeApply}
            </button>
          </div>
        )}
      </div>

      <div className="transcript-panel__body" ref={bodyRef} onScroll={handleScroll}>
        {q && !transcript.some((it) => it.text.toLowerCase().includes(q)) && (
          <div className="transcript-panel__nomatch">{t.noMatches}</div>
        )}
        {transcript.map((item, i) => {
          if (q && !item.text.toLowerCase().includes(q)) return null;
          const isActive = i === activeIndex;
          const words = item.text.split(/\s+/).filter(Boolean);
          const activeWordIdx = isActive && isPlaying
            ? findActiveWord(words.length, item.start, item.duration, currentTime, syncOffset)
            : -1;

          return (
            <div
              key={i}
              ref={isActive ? activeLineRef : undefined}
              className={`transcript-line${isActive ? " transcript-line--active" : ""}`}
              onClick={() => { if (editIdx !== i) handleLineClick(item.start); }}
              onKeyDown={(e) => {
                if (editIdx === i) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  handleLineClick(item.start);
                }
              }}
              role="button"
              tabIndex={0}
              aria-current={isActive ? "true" : undefined}
            >
              <span className="transcript-line__time">
                {formatTime(item.start)}
              </span>
              {editIdx === i ? (
                <span className="transcript-line__edit" onClick={(e) => e.stopPropagation()}>
                  <textarea
                    className="transcript-line__textarea"
                    value={editText}
                    autoFocus
                    rows={2}
                    dir="ltr"
                    aria-label={t.editLine}
                    onChange={(e) => setEditText(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Escape") setEditIdx(null);
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        if (editText.trim()) onEditLine(i, editText.trim());
                        setEditIdx(null);
                      }
                    }}
                  />
                  <span className="transcript-line__edit-actions">
                    <button className="transcript-panel__tool" disabled={!editText.trim()}
                      onClick={() => { onEditLine(i, editText.trim()); setEditIdx(null); }}>{t.editSave}</button>
                    <button className="transcript-panel__tool" onClick={() => setEditIdx(null)}>{t.editCancel}</button>
                    <button className="transcript-panel__tool" title={t.setNowHint}
                      onClick={() => { onSetLineTime(i, currentTime, false); setEditIdx(null); }}>{t.setNow}</button>
                    <button className="transcript-panel__tool" title={t.setNowShiftHint}
                      onClick={() => { onSetLineTime(i, currentTime, true); setEditIdx(null); }}>{t.setNowShift}</button>
                    <button className="transcript-panel__tool transcript-panel__tool--danger"
                      onClick={() => { if (window.confirm(t.editDeleteConfirm)) { onEditLine(i, null); setEditIdx(null); } }}>
                      {t.editDelete}
                    </button>
                  </span>
                </span>
              ) : (
              <>
              <span className="transcript-line__text" dir="ltr">
                {words.map((word, wi) => (
                  <TranscriptWord
                    key={wi}
                    word={word}
                    isActive={wi === activeWordIdx}
                    videoId={videoId}
                    lineIndex={i}
                    wordIndex={wi}
                    onWordClick={setPopup}
                  />
                ))}
                {showTranslation && lineTranslations[i] && (
                  <span className="transcript-line__tr" dir="auto">{lineTranslations[i]}</span>
                )}
              </span>
              <button
                className="transcript-line__editbtn"
                aria-label={`${t.editLine} ${formatTime(item.start)}`}
                title={t.editLine}
                onClick={(e) => { e.stopPropagation(); setEditText(item.text); setEditIdx(i); }}
              >
                {"\u270E"}
              </button>
              </>
              )}
            </div>
          );
        })}
      </div>

      {popup && transcript[popup.lineIndex] && (
        <WordPopup
          key={`${popup.lineIndex}-${popup.wordIndex}`}
          word={popup.word}
          wordIndex={popup.wordIndex}
          sentence={transcript[popup.lineIndex].text}
          sentenceTranslation={lineTranslations[popup.lineIndex] || undefined}
          targetLang={targetLang}
          anchorRect={popup.rect}
          videoId={videoId}
          videoTime={transcript[popup.lineIndex].start}
          onClose={closePopup}
        />
      )}

      {showScrollTop && (
        <button
          className="scroll-top-btn"
          onClick={scrollToTop}
          aria-label={t.scrollToTop}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="18 15 12 9 6 15" />
          </svg>
        </button>
      )}
    </section>
  );
}
