import { useEffect, useRef, useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { buildBackup, downloadText, restoreBackup, storageEstimate, SUB_SCALE, type Settings as S, type SubSize } from "../storage";
import { formatBytes } from "../library";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  settings: S;
  onChange: (s: S) => void;
}

const SIZES: SubSize[] = ["s", "m", "l", "xl"];

export default function Settings({ isOpen, onClose, settings, onChange }: Props) {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMsg(null);
    storageEstimate().then(setEst);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const exportBackup = () => {
    const { text, keys } = buildBackup();
    const d = new Date().toISOString().slice(0, 10);
    downloadText(`linguatube-backup-${d}.json`, text, "application/json");
    setMsg({ ok: true, text: `${t.backupSaved} (${keys})` });
  };

  const onRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) return setMsg({ ok: false, text: t.backupBad });
    const n = restoreBackup(await f.text());
    if (n < 0) return setMsg({ ok: false, text: t.backupBad });
    setMsg({ ok: true, text: `${t.backupRestored} (${n})` });
    setTimeout(() => window.location.reload(), 900);
  };

  const label: Record<SubSize, string> = { s: t.sizeS, m: t.sizeM, l: t.sizeL, xl: t.sizeXl };

  return (
    <>
      <div className="library__overlay" onClick={onClose} role="presentation" />
      <aside className="library settings" role="dialog" aria-modal="true" aria-label={t.settings}>
        <div className="library__handle" />
        <div className="library__header">
          <h2 className="library__title">{t.settings}</h2>
          <button className="library__close" onClick={onClose} aria-label="Close">{"✕"}</button>
        </div>

        <div className="library__list">
          <div className="settings__block">
            <div className="settings__label">{t.subSize}</div>
            <div className="settings__row" role="radiogroup" aria-label={t.subSize}>
              {SIZES.map((s) => (
                <button
                  key={s}
                  role="radio"
                  aria-checked={settings.subSize === s}
                  className={`transcript-helper__chip${settings.subSize === s ? " transcript-helper__chip--on" : ""}`}
                  onClick={() => onChange({ ...settings, subSize: s })}
                  style={{ fontSize: `${12 * SUB_SCALE[s] + 2}px` }}
                >
                  {label[s]}
                </button>
              ))}
            </div>
          </div>

          <div className="settings__block">
            <div className="settings__label">{t.backup}</div>
            <p className="settings__hint">{t.backupHint}</p>
            <div className="settings__row">
              <button className="library__btn library__btn--primary" onClick={exportBackup}>{t.backupExport}</button>
              <button className="library__btn" onClick={() => fileRef.current?.click()}>{t.backupRestore}</button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onRestoreFile} />
            </div>
            {msg && <div className={`settings__msg${msg.ok ? "" : " settings__msg--err"}`} role="status">{msg.text}</div>}
          </div>

          {est && (
            <div className="settings__block">
              <div className="settings__label">{t.storageUsed}</div>
              <p className="settings__hint">
                {formatBytes(est.usage) || "0 KB"} / {formatBytes(est.quota)}
              </p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
