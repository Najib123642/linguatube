import { useEffect, useRef, useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { formatBytes, sortedLibrary, type LibraryEntry } from "../library";
import { loadPosition } from "../storage";
import { formatTime } from "../utils";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  entries: LibraryEntry[];
  currentId: string | null;
  onOpen: (e: LibraryEntry) => void;
  onDelete: (id: string) => Promise<void>;
  onDeleteAll: () => Promise<void>;
  onRename: (id: string, title: string) => void;
}

const ALL = "__all__";

export default function Library({ isOpen, onClose, entries, currentId, onOpen, onDelete, onDeleteAll, onRename }: Props) {
  const { t, lang } = useI18n();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  useEffect(() => {
    if (!isOpen) {
      setConfirmId(null);
      setRenameId(null);
      setQuery("");
      return;
    }
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (renameId) setRenameId(null);
      else if (confirmId) setConfirmId(null);
      else onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, onClose, confirmId, renameId]);

  if (!isOpen) return null;

  const all = sortedLibrary(entries);
  const q = query.trim().toLowerCase();
  const list = q ? all.filter((e) => e.title.toLowerCase().includes(q)) : all;
  const used = entries.reduce((n, e) => n + (e.hasVideo ? e.sizeBytes ?? 0 : 0), 0);
  const dateFmt = new Intl.DateTimeFormat(lang === "fa" ? "fa-AF" : "en-US", { dateStyle: "medium" });

  const confirmDelete = async () => {
    if (!confirmId) return;
    setBusy(true);
    try {
      if (confirmId === ALL) await onDeleteAll();
      else await onDelete(confirmId);
    } finally {
      setBusy(false);
      setConfirmId(null);
    }
  };

  return (
    <>
      <div className="library__overlay" onClick={onClose} role="presentation" />
      <aside className="library" role="dialog" aria-modal="true" aria-label={t.library}>
        <div className="library__handle" />
        <div className="library__header">
          <h2 className="library__title">
            {t.library} {all.length > 0 && <span className="library__count">{all.length}</span>}
          </h2>
          <div className="library__header-right">
            {all.length > 0 && confirmId !== ALL && (
              <button className="library__link-danger" onClick={() => setConfirmId(ALL)}>
                {t.libDeleteAll}
              </button>
            )}
            <button ref={closeRef} className="library__close" onClick={onClose} aria-label="Close">
              {"✕"}
            </button>
          </div>
        </div>

        {confirmId === ALL && (
          <div className="library__confirm library__confirm--bar" role="alertdialog">
            <div className="library__confirm-title">{t.libConfirmAll}</div>
            <div className="library__confirm-text">{t.libConfirmAllDetail}</div>
            <div className="library__row">
              <button className="library__btn library__btn--danger" onClick={confirmDelete} disabled={busy}>
                {t.libYes}
              </button>
              <button className="library__btn" onClick={() => setConfirmId(null)} disabled={busy}>
                {t.libCancel}
              </button>
            </div>
          </div>
        )}

        {all.length > 4 && (
          <div className="library__search">
            <input
              className="library__search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.libSearch}
              aria-label={t.libSearch}
              dir="auto"
            />
          </div>
        )}

        <div className="library__list">
          {list.length === 0 && all.length > 0 ? (
            <div className="library__empty"><div className="library__empty-title">{t.libNoResults}</div></div>
          ) : list.length === 0 ? (
            <div className="library__empty">
              <div className="library__empty-title">{t.libEmpty}</div>
              <div className="library__empty-hint">{t.libEmptyHint}</div>
            </div>
          ) : (
            list.map((e) => {
              const needsFile = e.kind === "local" && !e.hasVideo;
              const confirming = confirmId === e.id;
              return (
                <div key={e.id} className={`library__card${e.id === currentId ? " library__card--current" : ""}`}>
                  <div className="library__card-main">
                    <div className="library__thumb" aria-hidden="true">
                      {e.thumb ? <img src={e.thumb} alt="" loading="lazy" /> : <span>{e.kind === "youtube" ? "▶" : "🎞"}</span>}
                    </div>
                    <div className="library__info">
                      {renameId === e.id ? (
                        <form
                          className="library__rename"
                          onSubmit={(ev) => {
                            ev.preventDefault();
                            onRename(e.id, renameValue);
                            setRenameId(null);
                          }}
                        >
                          <input
                            className="library__search-input"
                            value={renameValue}
                            onChange={(ev) => setRenameValue(ev.target.value)}
                            maxLength={120}
                            autoFocus
                            dir="auto"
                            aria-label={t.libRename}
                          />
                          <button className="library__btn library__btn--primary" type="submit">{t.libSave}</button>
                        </form>
                      ) : (
                        <div className="library__name" dir="auto">{e.title}</div>
                      )}
                      <div className="library__meta">
                        {e.kind === "youtube" ? t.libYouTube : t.libGallery}
                        {e.lines > 0 && <> {"·"} {e.lines} {t.libLines}</>}
                        {" · "}
                        {dateFmt.format(new Date(e.openedAt))}
                      </div>
                      <div className="library__chips">
                        {e.kind === "local" && (
                          <span className={`library__chip${needsFile ? " library__chip--warn" : ""}`}>
                            {needsFile ? t.libNeedsFile : `${t.libSaved}${e.sizeBytes ? ` · ${formatBytes(e.sizeBytes)}` : ""}`}
                          </span>
                        )}
                        {e.lines === 0 && <span className="library__chip library__chip--warn">{t.libNoSubs}</span>}
                        {loadPosition(e.id) > 3 && (
                          <span className="library__chip">{t.libResume} {formatTime(loadPosition(e.id))}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {confirming ? (
                    <div className="library__confirm" role="alertdialog">
                      <div className="library__confirm-title">{t.libConfirm}</div>
                      <div className="library__confirm-text">{t.libConfirmDetail}</div>
                      <div className="library__row">
                        <button className="library__btn library__btn--danger" onClick={confirmDelete} disabled={busy}>
                          {t.libYes}
                        </button>
                        <button className="library__btn" onClick={() => setConfirmId(null)} disabled={busy}>
                          {t.libCancel}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="library__row">
                      <button className="library__btn library__btn--primary" onClick={() => onOpen(e)}>
                        {needsFile ? t.libAttach : t.libOpen}
                      </button>
                      <button
                        className="library__btn"
                        onClick={() => { setRenameId(e.id); setRenameValue(e.title); }}
                        aria-label={`${t.libRename}: ${e.title}`}
                      >
                        {t.libRename}
                      </button>
                      <button className="library__btn library__btn--ghost-danger" onClick={() => setConfirmId(e.id)}>
                        {t.libDelete}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {used > 0 && (
          <div className="library__footer">
            {t.libStorage}: {formatBytes(used)}
          </div>
        )}
      </aside>
    </>
  );
}
