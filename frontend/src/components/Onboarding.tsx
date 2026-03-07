import { useState } from "react";
import { useI18n } from "../contexts/I18nContext";

const VISITED_KEY = "linguatube_visited";

interface Props {
  onComplete: () => void;
}

export default function Onboarding({ onComplete }: Props) {
  const { t } = useI18n();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(VISITED_KEY) !== null;
    } catch {
      return false;
    }
  });

  if (dismissed) {
    return null;
  }

  const handleStart = () => {
    try {
      localStorage.setItem(VISITED_KEY, "true");
    } catch {
      /* storage unavailable */
    }
    setDismissed(true);
    onComplete();
  };

  return (
    <div className="onboarding" role="dialog" aria-labelledby="onboarding-title">
      <div className="onboarding__icon" aria-hidden="true">L</div>
      <h1 className="onboarding__name" id="onboarding-title">{t.appName}</h1>
      <p className="onboarding__tagline">{t.tagline}</p>
      <div className="onboarding__features">
        <div className="onboarding__feature">
          <span aria-hidden="true">&#127916;</span> {t.feature1}
        </div>
        <div className="onboarding__feature">
          <span aria-hidden="true">&#128214;</span> {t.feature2}
        </div>
        <div className="onboarding__feature">
          <span aria-hidden="true">&#127758;</span> {t.feature3}
        </div>
      </div>
      <button className="onboarding__start-btn" onClick={handleStart}>
        {t.getStarted}
      </button>
    </div>
  );
}
