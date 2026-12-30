import { useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { BUILD } from "../app";
import { checkForUpdate, installUpdate, useUpdate } from "../updates";
import { fill, useNum } from "../ui/kit";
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
        <p className="hint">{t.updAvailable}{!u.full && <> · <bdi>{formatBytes(u.size ?? 0)}</bdi></>}. {u.full ? t.updFullHint : t.updBusyHint}</p>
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
