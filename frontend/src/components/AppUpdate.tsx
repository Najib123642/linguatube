import { useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { BUILD } from "../app";
import { checkForUpdate, installUpdate, useUpdate } from "../updates";
import { Sheet, fill, useNum } from "../ui/kit";
import { formatBytes } from "../library";

/** Settings (Android app): which version this is, and the button that updates it. */
export function UpdateCard() {
  const { t } = useI18n();
  const num = useNum();
  const u = useUpdate();
  return (
    <div className="card">
      <h4>{t.appVersion} <bdi>1.0.{BUILD}</bdi></h4>
      {u.status === "latest" && <p className="hint">{t.updLatest}</p>}
      {u.status === "offline" && <p className="hint bad">{t.updOffline}</p>}
      {u.status === "failed" && <p className="hint bad">{t.updFailed}</p>}
      {u.status === "available" && (
        <p className="hint">{t.updAvailable}{!!u.size && <> · <bdi>{formatBytes(u.size)}</bdi></>}. {u.full ? t.updFullHint : t.updBusyHint}</p>
      )}
      {u.status === "installing" ? (
        <>
          <p className="hint" role="status">{fill(t.updInstalling, { n: num(u.percent ?? 0) })}</p>
          <i className="bar2"><u style={{ width: `${u.percent ?? 0}%` }} /></i>
        </>
      ) : u.status === "available" || u.status === "failed" ? (
        <button type="button" className="black wide" onClick={() => void installUpdate()}>{u.full ? t.updFull : t.updNow}</button>
      ) : (
        <button type="button" className="soft wide" disabled={u.status === "checking"} onClick={() => void checkForUpdate()}>{u.status === "checking" ? t.updChecking : t.updCheck}</button>
      )}
    </div>
  );
}

/** Android app: asks by itself as soon as something newer is found. "Later" holds until the next start. */
export function UpdatePrompt({ hold }: { hold: boolean }) {
  const { t } = useI18n();
  const num = useNum();
  const u = useUpdate();
  const [later, setLater] = useState(0);
  const [started, setStarted] = useState(false);
  const open =
    !hold && u.status !== "idle" && later !== u.version &&
    (u.status === "available" || (started && (u.status === "installing" || u.status === "failed")));
  if (!open) return null;
  const busy = u.status === "installing";
  return (
    <Sheet open title={t.updTitle} onClose={() => !busy && setLater(u.version ?? 0)}>
      <p className="updq">{t.updAsk}</p>
      {!!u.size && <p className="updsize">{t.updSize}<bdi>{formatBytes(u.size)}</bdi></p>}
      <p className="hint center">{u.full ? t.updFullHint : t.updBusyHint}</p>
      {u.status === "failed" && <p className="hint center bad" role="alert">{t.updFailed}</p>}
      {busy ? (
        <>
          <p className="hint center" role="status">{fill(t.updInstalling, { n: num(u.percent ?? 0) })}</p>
          <i className="bar2"><u style={{ width: `${u.percent ?? 0}%` }} /></i>
        </>
      ) : (
        <div className="two">
          <button type="button" className="black" onClick={() => { setStarted(true); void installUpdate(); if (u.full) setLater(u.version ?? 0); }}>
            {u.full ? t.updFull : t.updNow}
          </button>
          <button type="button" className="soft" onClick={() => setLater(u.version ?? 0)}>{t.updLater}</button>
        </div>
      )}
    </Sheet>
  );
}

/** Home (Android app): shown only when something newer is waiting. */
export function UpdateBanner({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  const u = useUpdate();
  const [closed, setClosed] = useState(false);
  if (closed || u.status !== "available") return null;
  return (
    <div className="install-banner" role="status">
      <span>{t.updAvailable}</span>
      <button type="button" className="black" onClick={onOpen}>{t.updNow}</button>
      <button type="button" className="ib" onClick={() => setClosed(true)} aria-label={t.dismiss}>&#10005;</button>
    </div>
  );
}
