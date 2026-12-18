import { useEffect, useRef, useCallback, useState } from "react";
import { useBookmarks } from "../contexts/BookmarkContext";
import { useI18n } from "../contexts/I18nContext";
import { formatTime } from "../utils";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSeek: (time: number) => void;
  videoId: string | null;
  titles: Record<string, string>;
  onOpenVideo: (id: string) => void;
}

export default function BookmarkPanel({
  isOpen,
  onClose,
  onSeek,
  videoId,
  titles,
  onOpenVideo,
}: Props) {
  const { bookmarks, removeBookmark, exportBookmarks, setNote } = useBookmarks();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const { t } = useI18n();
  const panelRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [scope, setScope] = useState<"video" | "all">("video");
  const effectiveScope = videoId ? scope : "all";
  const filteredBookmarks = effectiveScope === "video"
    ? bookmarks.filter((b) => b.videoId === videoId)
    : bookmarks;

  // Focus trap + Escape key
  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current = document.activeElement as HTMLElement;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }

      if (e.key === "Tab" && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    // Focus the close button after a frame so the panel is rendered
    requestAnimationFrame(() => {
      const closeBtn = panelRef.current?.querySelector<HTMLElement>(".bookmark-sheet__close");
      closeBtn?.focus();
    });

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  const handleSeek = useCallback(
    (time: number) => {
      onSeek(time);
    },
    [onSeek],
  );

  if (!isOpen) return null;

  return (
    <>
      <div
        className="bookmark-sheet__overlay"
        onClick={onClose}
        role="presentation"
      />
      <aside
        ref={panelRef}
        className="bookmark-sheet"
        role="dialog"
        aria-label={t.bookmarks}
        aria-modal="true"
      >
        <div className="bookmark-sheet__handle" />

        <div className="bookmark-sheet__header">
          <h2 className="bookmark-sheet__title">{t.bookmarks}</h2>
          <div className="bookmark-sheet__header-right">
            {bookmarks.length > 0 && (
              <button
                className="bookmark-sheet__export"
                onClick={exportBookmarks}
                aria-label={t.exportBookmarks}
              >
                {t.exportCsv} {"\u2193"}
              </button>
            )}
            <button
              className="bookmark-sheet__close"
              onClick={onClose}
              aria-label="Close"
            >
              {"\u2715"}
            </button>
          </div>
        </div>

        {videoId && bookmarks.length > 0 && (
          <div className="bookmark-sheet__scope" role="radiogroup" aria-label={t.savedWords}>
            {(["video", "all"] as const).map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={scope === k}
                className={`transcript-helper__chip${scope === k ? " transcript-helper__chip--on" : ""}`}
                onClick={() => setScope(k)}
              >
                {k === "video" ? t.scopeVideo : `${t.scopeAll} (${bookmarks.length})`}
              </button>
            ))}
          </div>
        )}

        <div className="bookmark-sheet__list">
          {filteredBookmarks.length === 0 ? (
            <div className="bookmark-sheet__empty">
              <div className="bookmark-sheet__empty-icon" aria-hidden="true">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                </svg>
              </div>
              <div className="bookmark-sheet__empty-title">
                {t.noBookmarks}
              </div>
            </div>
          ) : (
            filteredBookmarks.map((b) => (
              <div
                key={`${b.word}-${b.timestamp}`}
                className="bookmark-sheet__card"
              >
                <div className="bookmark-sheet__word-info">
                  <div className="bookmark-sheet__word">{b.word}</div>
                  <div className="bookmark-sheet__translation">
                    {b.translation}
                  </div>
                  {effectiveScope === "all" && titles[b.videoId] && (
                    <div className="bookmark-sheet__from" dir="auto">{titles[b.videoId]}</div>
                  )}
                  {b.sentence && (
                    <div className="bookmark-sheet__sentence" dir="ltr">{b.sentence}</div>
                  )}
                  {b.sentenceTranslation && (
                    <div className="bookmark-sheet__sentence bookmark-sheet__sentence--tr" dir="auto">{b.sentenceTranslation}</div>
                  )}
                  {editing === `${b.word}|${b.videoId}` ? (
                    <div className="bookmark-sheet__note-edit">
                      <input
                        className="bookmark-sheet__note-input"
                        value={draft}
                        autoFocus
                        maxLength={300}
                        placeholder={t.notePlaceholder}
                        dir="auto"
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { setNote(b.word, b.videoId, draft); setEditing(null); }
                          if (e.key === "Escape") { e.stopPropagation(); setEditing(null); }
                        }}
                        onBlur={() => { setNote(b.word, b.videoId, draft); setEditing(null); }}
                      />
                    </div>
                  ) : (
                    <button
                      className={`bookmark-sheet__note${b.note ? "" : " bookmark-sheet__note--empty"}`}
                      dir="auto"
                      onClick={() => { setDraft(b.note || ""); setEditing(`${b.word}|${b.videoId}`); }}
                    >
                      {b.note ? `\u270E ${b.note}` : `+ ${t.noteAdd}`}
                    </button>
                  )}
                </div>
                {b.videoId === videoId ? (
                  <button
                    className="bookmark-sheet__time"
                    onClick={() => handleSeek(b.videoTime)}
                    aria-label={`Seek to ${formatTime(b.videoTime)}`}
                  >
                    {formatTime(b.videoTime)}
                  </button>
                ) : (
                  <button
                    className="bookmark-sheet__time bookmark-sheet__time--open"
                    onClick={() => { onClose(); onOpenVideo(b.videoId); }}
                    aria-label={`${t.openVideo}: ${titles[b.videoId] || b.videoId}`}
                    title={titles[b.videoId] || b.videoId}
                  >
                    {t.openVideo}
                  </button>
                )}
                <button
                  className="bookmark-sheet__delete"
                  onClick={() => removeBookmark(b.word, b.videoId)}
                  aria-label={`${t.delete} ${b.word}`}
                >
                  {"\u2715"}
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
    </>
  );
}
