import { useState, useEffect, useRef } from "react";
import { useI18n } from "../contexts/I18nContext";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISSED_KEY = "linguatube_install_dismissed";

export default function InstallPrompt() {
  const { t } = useI18n();
  const [isVisible, setIsVisible] = useState(false);
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (sessionStorage.getItem(DISMISSED_KEY) === "true") {
      return;
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredPromptRef.current = e as BeforeInstallPromptEvent;
      setIsVisible(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  const handleInstall = async () => {
    const prompt = deferredPromptRef.current;
    if (!prompt) return;

    await prompt.prompt();
    const { outcome } = await prompt.userChoice;

    if (outcome === "accepted") {
      setIsVisible(false);
    }

    deferredPromptRef.current = null;
  };

  const handleDismiss = () => {
    setIsVisible(false);
    sessionStorage.setItem(DISMISSED_KEY, "true");
    deferredPromptRef.current = null;
  };

  if (!isVisible) return null;

  return (
    <div className="install-banner" role="alert">
      <span className="install-banner__text">{t.install}</span>
      <button className="install-banner__install-btn" onClick={handleInstall}>
        {t.install}
      </button>
      <button
        className="install-banner__dismiss-btn"
        onClick={handleDismiss}
        aria-label={t.dismiss}
      >
        &#10005;
      </button>
    </div>
  );
}
