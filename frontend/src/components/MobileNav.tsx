import { useI18n } from "../contexts/I18nContext";

interface Props {
  activeTab: string;
  onTabChange: (tab: string) => void;
}

const TABS = [
  { id: "home", labelKey: "home" as const },
  { id: "library", labelKey: "library" as const },
  { id: "bookmarks", labelKey: "bookmarks" as const },
  { id: "quiz", labelKey: "quizMe" as const },
];

function TabIcon({ id, active }: { id: string; active: boolean }) {
  const stroke = "currentColor";
  const sw = "1.5";
  if (id === "home") {
    return (
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M1 6.5L8 1l7 5.5V15H10v-4H6v4H1z" />
      </svg>
    );
  }
  if (id === "library") {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill={active ? "currentColor" : "none"} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18M8 4v5M16 4v5" />
      </svg>
    );
  }
  if (id === "bookmarks") {
    return active ? (
      <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M3 2h10a1 1 0 0 1 1 1v11l-6-3-6 3V3a1 1 0 0 1 1-1z" />
      </svg>
    ) : (
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 2h10a1 1 0 0 1 1 1v11l-6-3-6 3V3a1 1 0 0 1 1-1z" />
      </svg>
    );
  }
  return (
    <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke={stroke} strokeWidth={sw} strokeLinecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <circle cx="8" cy="8" r="3" />
      <circle cx="8" cy="8" r="0.5" fill="currentColor" />
    </svg>
  );
}

export default function MobileNav({ activeTab, onTabChange }: Props) {
  const { t } = useI18n();

  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {TABS.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            className={`bottom-nav__tab${isActive ? " bottom-nav__tab--active" : ""}`}
            onClick={() => onTabChange(tab.id)}
            aria-current={isActive ? "page" : undefined}
          >
            <TabIcon id={tab.id} active={isActive} />
            <span className="bottom-nav__label">{t[tab.labelKey]}</span>
          </button>
        );
      })}
    </nav>
  );
}
