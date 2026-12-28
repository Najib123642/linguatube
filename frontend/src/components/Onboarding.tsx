import { useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import Icon from "../ui/Icon";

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
    <div className="ou onboarding" role="dialog" aria-labelledby="onboarding-title">
      <h1 className="onboarding__name" id="onboarding-title">{t.appName}</h1>
      <p className="onboarding__tagline">{t.tagline}</p>
      <ul className="card">
        <li><Icon name="image" size={20} /> {t.feature1}</li>
        <li><Icon name="captions" size={20} /> {t.feature2}</li>
        <li><Icon name="languages" size={20} /> {t.feature3}</li>
      </ul>
      <button className="black wide" onClick={handleStart}>{t.getStarted}</button>
    </div>
  );
}
