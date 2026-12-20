import { useEffect, useMemo, useState } from "react";
import type { TranscriptItem } from "../types";
import { TRANSLATION_LANGS } from "../types";
import { useI18n } from "../contexts/I18nContext";
import { downloadText } from "../storage";
import { safeFileName } from "../srt";

type Mode = "en" | "tr" | "both";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  transcript: TranscriptItem[];
  translations: string[];
  targetLang: string;
  fileBase: string;
}

/** The whole transcript as plain text, in three layouts: English, translation, or both line by line. */
export default function FullText({ isOpen, onClose, transcript, translations, targetLang, fileBase }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>("both");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const done = translations.filter(Boolean).length;
  const n = transcript.length;
  const langLabel = TRANSLATION_LANGS.find((l) => l.code === targetLang)?.labelNative ?? targetLang;

  const text = useMemo(() => {
    const en = transcript.map((x) => x.text);
    if (mode === "en") return en.join("\n");
    if (mode === "tr") return transcript.map((_, i) => translations[i] || "").join("\n");
    return en.map((line, i) => (translations[i] ? `${line}\n${translations[i]}` : line)).join("\n\n");
  }, [mode, transcript, translations]);

  if (!isOpen) return null;

  const rtl = mode === "tr" && ["fa", "ar", "ur", "he"].includes(targetLang);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const suffix = mode === "en" ? "en" : mode === "tr" ? targetLang : `en-${targetLang}`;

  return (
    <>
      <div className="library__overlay" onClick={onClose} role="presentation" />
      <aside className="library fulltext" role="dialog" aria-modal="true" aria-label={t.fullText}>
        <div className="library__handle" />
        <div className="library__header">
          <h2 className="library__title">{t.fullText}</h2>
          <button className="library__close" onClick={onClose} aria-label="Close">{"\u2715"}</button>
        </div>
        <div className="fulltext__tabs" role="tablist">
          {([["en", t.ftEnglish], ["tr", langLabel], ["both", t.ftBoth]] as [Mode, string][]).map(([m, label]) => (
            <button key={m} role="tab" aria-selected={mode === m}
              className={`fulltext__tab${mode === m ? " fulltext__tab--on" : ""}`} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </div>
        {mode !== "en" && done < n && (
          <div className="fulltext__progress" role="status">
            {t.ftProgress.replace("{done}", String(done)).replace("{n}", String(n))}
          </div>
        )}
        <pre className="fulltext__body" dir={rtl ? "rtl" : "auto"} data-testid="fulltext-body">{text}</pre>
        <div className="fulltext__actions">
          <button className="transcript-panel__tool" onClick={copy}>{copied ? t.ftCopied : t.ftCopy}</button>
          <button className="transcript-panel__tool"
            onClick={() => downloadText(`${safeFileName(fileBase)}-${suffix}.txt`, text, "text/plain")}>
            {t.ftDownload}
          </button>
        </div>
      </aside>
    </>
  );
}
