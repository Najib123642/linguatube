import { useI18n } from "../contexts/I18nContext";
import { sortedLibrary, type LibraryEntry } from "../library";
import { loadPosition } from "../storage";
import { formatTime } from "../utils";

interface Props {
  entries: LibraryEntry[];
  onOpen: (e: LibraryEntry) => void;
  onSeeAll: () => void;
}

/** Home screen: the last videos you opened, so you can jump back in. */
export default function RecentList({ entries, onOpen, onSeeAll }: Props) {
  const { t } = useI18n();
  const list = sortedLibrary(entries).slice(0, 4);
  if (list.length === 0) return null;

  return (
    <section className="recent" aria-label={t.recentTitle}>
      <div className="recent__head">
        <h2 className="recent__title">{t.recentTitle}</h2>
        {entries.length > list.length && (
          <button className="recent__all" onClick={onSeeAll}>{t.seeAll} ({entries.length})</button>
        )}
      </div>
      <div className="recent__list">
        {list.map((e) => {
          const pos = loadPosition(e.id);
          const needsFile = e.kind === "local" && !e.hasVideo;
          return (
            <button key={e.id} className="recent__card" onClick={() => onOpen(e)}>
              <span className="recent__thumb" aria-hidden="true">
                {e.thumb ? <img src={e.thumb} alt="" loading="lazy" /> : <span>{e.kind === "youtube" ? "▶" : "🎞"}</span>}
              </span>
              <span className="recent__info">
                <span className="recent__name" dir="auto">{e.title}</span>
                <span className="recent__meta">
                  {pos > 3 ? `${t.libResume} ${formatTime(pos)}` : e.lines > 0 ? `${e.lines} ${t.libLines}` : t.libNoSubs}
                  {needsFile ? ` · ${t.libNeedsFile}` : ""}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
