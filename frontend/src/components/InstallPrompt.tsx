import { useState, useEffect, useRef } from "react";
import { useI18n } from "../contexts/I18nContext";
import { APP } from "../app";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISSED_KEY = "linguatube_install_dismissed";

/** On an Android phone's browser the real app is offered instead of the browser's own "install". */
const androidBrowser = () =>
  !APP && /Android/i.test(navigator.userAgent) && !window.matchMedia("(display-mode: standalone)").matches;

export default function InstallPrompt() {
  const { t } = useI18n();
  const [isVisible, setIsVisible] = useState(false);
  const [android] = useState(androidBrowser);
  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (sessionStorage.getItem(DISMISSED_KEY) === "true") {
      return;
    }
    if (android) {
      setIsVisible(true);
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
  }, [android]);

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
      <span className="install-banner__text">{android ? t.getAndroid : t.install}</span>
      {android ? (
        <a className="black" href="/download">{t.download}</a>
      ) : (
        <button type="button" className="black" onClick={handleInstall}>{t.install}</button>
      )}
      <button
        type="button"
        className="ib"
        onClick={handleDismiss}
        aria-label={t.dismiss}
      >
        &#10005;
      </button>
    </div>
  );
}
