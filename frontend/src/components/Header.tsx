import { useTheme } from "../contexts/ThemeContext";
import { useI18n } from "../contexts/I18nContext";

interface Props {
  inVideo?: boolean;
  onHome?: () => void;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  onOpenBookmarks: () => void;
  onOpenQuiz: () => void;
}

export default function Header({ inVideo, onHome, onOpenLibrary, onOpenSettings, onOpenBookmarks, onOpenQuiz }: Props) {
  const { theme, toggleTheme } = useTheme();
  const { t, lang, toggleLang } = useI18n();

  return (
    <header className="header" role="banner">
      {inVideo && onHome && (
        <button className="header__btn header__btn--wide header__home" onClick={onHome} aria-label={t.home} title={t.home}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 11l9-8 9 8" /><path d="M5 10v10h5v-6h4v6h5V10" />
          </svg>
          <span className="header__btn-label">{t.home}</span>
        </button>
      )}
      <svg className="header__icon" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#6366f1" />
            <stop offset="100%" stopColor="#a78bfa" />
          </linearGradient>
        </defs>
        <rect width="28" height="28" rx="10" fill="url(#lg)" />
        <polygon points="10,8 22,14 10,20" fill="white" />
        <rect x="6" y="19" width="16" height="2" rx="1" fill="white" opacity="0.6" />
      </svg>
      <span className="header__name" onClick={onHome} style={onHome && inVideo ? { cursor: "pointer" } : undefined}>{t.appName}</span>
      <div className="header__controls">
        <button
          className="header__btn header__btn--wide"
          onClick={onOpenLibrary}
          aria-label={t.library}
          title={t.library}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M3 9h18M8 4v5M16 4v5" />
            <path d="M10 14l4 2-4 2z" fill="currentColor" />
          </svg>
          <span className="header__btn-label">{t.library}</span>
        </button>
        <button className="header__btn header__btn--wide header__btn--desktop" onClick={onOpenBookmarks} title={t.bookmarks}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
          <span className="header__btn-label">{t.bookmarks}</span>
        </button>
        <button className="header__btn header__btn--wide header__btn--desktop" onClick={onOpenQuiz} title={t.quizMe}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <circle cx="8" cy="8" r="6" /><circle cx="8" cy="8" r="3" /><circle cx="8" cy="8" r="0.5" fill="currentColor" />
          </svg>
          <span className="header__btn-label">{t.quizMe}</span>
        </button>
        <button
          className="header__btn"
          onClick={onOpenSettings}
          aria-label={t.settings}
          title={t.settings}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
          </svg>
        </button>
        <button
          className="header__btn"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? t.lightMode : t.darkMode}
        >
          {theme === "dark" ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <circle cx="8" cy="8" r="3" />
              <line x1="8" y1="1" x2="8" y2="2.5" />
              <line x1="8" y1="13.5" x2="8" y2="15" />
              <line x1="1" y1="8" x2="2.5" y2="8" />
              <line x1="13.5" y1="8" x2="15" y2="8" />
              <line x1="3.05" y1="3.05" x2="4.1" y2="4.1" />
              <line x1="11.9" y1="11.9" x2="12.95" y2="12.95" />
              <line x1="12.95" y1="3.05" x2="11.9" y2="4.1" />
              <line x1="4.1" y1="11.9" x2="3.05" y2="12.95" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M13.5 10.5A6 6 0 0 1 5.5 2.5a6 6 0 1 0 8 8z" />
            </svg>
          )}
        </button>
        <button
          className="header__btn header__btn--lang"
          onClick={toggleLang}
          aria-label={lang === "en" ? "Switch to Farsi" : "Switch to English"}
        >
          {lang === "en" ? "\u0641\u0627" : "EN"}
        </button>
      </div>
    </header>
  );
}
