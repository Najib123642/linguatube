import { useBookmarks } from "../contexts/BookmarkContext";
import { useProgress } from "../contexts/ProgressContext";
import { useI18n } from "../contexts/I18nContext";

interface Props {
  totalWords: number;
}

export default function StatsBar({ totalWords }: Props) {
  const { bookmarks } = useBookmarks();
  const { learnedWords, streak } = useProgress();
  const { t } = useI18n();

  return (
    <div className="stats-bar" role="status" aria-label="Learning statistics">
      <div className="stats-bar__item">
        <span className="stats-bar__icon stats-bar__icon--indigo" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 2h4.5c1.1 0 2 .9 2 2v10l-1-1-1.5 1.5L4.5 13 3 14.5 1.5 13 0 14V4c0-1.1.9-2 2-2z" transform="translate(3, 0) scale(0.75)" />
            <path d="M8 2h4.5c1.1 0 2 .9 2 2v10l-1-1-1.5 1.5-1.5-1.5-1.5 1.5-1.5-1.5V4c0-1.1.9-2 2-2z" transform="translate(3, 0) scale(0.75)" />
          </svg>
        </span>
        <div className="stats-bar__info">
          <span className="stats-bar__value">{totalWords}</span>
          <span className="stats-bar__label">{t.words}</span>
        </div>
      </div>
      <div className="stats-bar__item">
        <span className="stats-bar__icon stats-bar__icon--yellow" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 1.5l1.85 3.75L14 5.9l-3 2.92.71 4.13L8 10.94l-3.71 2.01L5 8.82 2 5.9l4.15-.65L8 1.5z" />
          </svg>
        </span>
        <div className="stats-bar__info">
          <span className="stats-bar__value stats-bar__value--yellow">{bookmarks.length}</span>
          <span className="stats-bar__label">{t.saved}</span>
        </div>
      </div>
      <div className="stats-bar__item">
        <span className="stats-bar__icon stats-bar__icon--green" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3.5 8.5 6.5 11.5 12.5 5.5" />
          </svg>
        </span>
        <div className="stats-bar__info">
          <span className="stats-bar__value stats-bar__value--green">{learnedWords.size}</span>
          <span className="stats-bar__label">{t.wordsLearned}</span>
        </div>
      </div>
      <div className="stats-bar__item">
        <span className="stats-bar__icon stats-bar__icon--orange" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="currentColor">
            <path d="M9.5 2L5.5 9h3.5l-1 5 5-7H9.5L11 2H9.5z" />
          </svg>
        </span>
        <div className="stats-bar__info">
          <span className="stats-bar__value stats-bar__value--accent">{streak}</span>
          <span className="stats-bar__label">{t.streak}</span>
        </div>
      </div>
    </div>
  );
}
