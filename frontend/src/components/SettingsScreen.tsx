import { APP, BUNDLED_MODEL } from "../app";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../contexts/I18nContext";
import { buildBackup, downloadText, restoreBackup, storageEstimate, SPEEDS, type Settings, type SubSize, type SubStyle } from "../storage";
import { formatBytes } from "../library";
import { MODELS, MODEL_MB, MULTI_MODELS, type MultiQuality, type Quality } from "../models";
import { SPEECH_LANGS } from "../languages";
import { TRANSLATION_LANGS } from "../types";
import { removeDownload, startDownload, useDownloads } from "../downloads";
import { Line, Page, Seg, Sheet, Switch, fill, useNum } from "../ui/kit";
import Icon from "../ui/Icon";
import { UpdateCard } from "./AppUpdate";

interface Props {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  showTr: boolean;
  onShowTr: (v: boolean) => void;
  targetLang: string;
  onTargetLang: () => void;
}

export default function SettingsScreen({ settings, onChange, showTr, onShowTr, targetLang, onTargetLang }: Props) {
  const { t, lang, setLang } = useI18n();
  const num = useNum();
  const downloads = useDownloads();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [remove, setRemove] = useState<string | null>(null);
  const [safe, setSafe] = useState<boolean | null>(null);
  const protect = async () => {
    const ok = await navigator.storage?.persist?.().catch(() => false);
    setSafe(!!ok);
  };

  useEffect(() => {
    void storageEstimate().then(setEst);
    void navigator.storage?.persisted?.().then(setSafe, () => {});
  }, [downloads.done]);

  const exportBackup = () => {
    const { text, keys } = buildBackup();
    downloadText(`linguatube-backup-${new Date().toISOString().slice(0, 10)}.json`, text, "application/json");
    setMsg({ ok: true, text: `${t.backupSaved} (${num(keys)})` });
  };

  const onRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) return setMsg({ ok: false, text: t.backupBad });
    const n = restoreBackup(await f.text());
    if (n < 0) return setMsg({ ok: false, text: t.backupBad });
    setMsg({ ok: true, text: `${t.backupRestored} (${num(n)})` });
    setTimeout(() => window.location.reload(), 900);
  };

  const pack = (model: string, name: string) => {
    const busy = downloads.busy[model];
    const have = downloads.done.has(model);
    const saved = have ? undefined : downloads.partial[model];
    return (
      <div className="row pack" key={model}>
        <span className="nm">
          <b>{name}</b>
          <small>
            <bdi>{num(MODEL_MB[model])} MB</bdi>
            {busy === undefined && saved !== undefined && <span> · {fill(t.partSaved, { n: num(saved) })}</span>}
            {busy === undefined && downloads.failed[model] && <span className="bad"> · {downloads.failed[model] === "space" ? t.notSaved : t.downloadFailed}</span>}
          </small>
          {busy !== undefined && <i className="bar2"><u style={{ width: `${busy}%` }} /></i>}
        </span>
        {busy !== undefined ? (
          <em className="pct">{num(busy)}٪</em>
        ) : APP && model === BUNDLED_MODEL ? (
          <span className="have"><Icon name="circle-check" size={17} weight={2.2} /> {t.builtIn}</span>
        ) : have ? (
          <>
            <span className="have"><Icon name="circle-check" size={17} weight={2.2} /> {t.downloaded}</span>
            <button type="button" className="ib" onClick={() => setRemove(model)} aria-label={`${t.delete}: ${name}`}><Icon name="trash-2" size={17} /></button>
          </>
        ) : (
          <>
            <button type="button" className="black" onClick={() => void startDownload(model)}>{saved === undefined ? t.download : t.resume}</button>
            {saved !== undefined && <button type="button" className="ib" onClick={() => setRemove(model)} aria-label={`${t.delete}: ${name}`}><Icon name="trash-2" size={17} /></button>}
          </>
        )}
      </div>
    );
  };

  const preview: Record<SubStyle, React.ReactNode> = {
    simple: <span className="pv pv-bubble"><i /><i /><i /></span>,
    big: <span className="pv pv-big">Aa</span>,
    ring: <span className="pv pv-ring"><i /><i /><i /></span>,
    dust: <span className="pv pv-dust"><i /><i /><i /><i /><i /><i /><i /></span>,
  };
  const styleName: Record<SubStyle, string> = { simple: t.styleSimple, big: t.styleBig, ring: t.styleRing, dust: t.styleDust };
  const qualityName: Record<Quality, string> = { fast: t.genFast, accurate: t.genAccurate, best: t.genBest };
  const multiName: Record<MultiQuality, string> = { light: t.multiLight, strong: t.multiStrong };
  const heard = new Set(settings.heard);
  const toggleHeard = (code: string) => {
    if (code === "en") return;
    onChange({ heard: heard.has(code) ? settings.heard.filter((x) => x !== code) : [...settings.heard, code] });
  };

  return (
    <>
      <Page title={t.settings} sub={t.settingsSub}>
        {APP ? (
          <UpdateCard />
        ) : (
          <div className="card">
            <a className="opt" href="/download">
              <span>
                {t.getApp}
                <small>{t.getAppHint}</small>
              </span>
              <span className="chev go-chev"><Icon name="chevron-right" size={18} /></span>
            </a>
          </div>
        )}
        <div className="card">
          <h4>{t.speed}</h4>
          <Seg label={t.speed} value={settings.speed} onChange={(speed) => onChange({ speed })} options={SPEEDS.map((s) => [s, num(s)])} />
        </div>

        <div className="card">
          <h4>{t.subtitles}</h4>
          <Line label={t.showSubs}><Switch on={settings.showSubs} label={t.showSubs} onChange={(showSubs) => onChange({ showSubs })} /></Line>
          <Line label={t.loopLine}><Switch on={settings.repeat} label={t.loopLine} onChange={(repeat) => onChange({ repeat })} /></Line>
          <Line label={t.autoPause}><Switch on={settings.autoPause} label={t.autoPause} onChange={(autoPause) => onChange({ autoPause })} /></Line>
          <div className="tiles" role="radiogroup" aria-label={t.subStyle}>
            {(Object.keys(preview) as SubStyle[]).map((s) => (
              <button type="button" key={s} role="radio" aria-checked={settings.style === s} className={settings.style === s ? "on" : ""} onClick={() => onChange({ style: s })}>
                {preview[s]}
                <b>{styleName[s]}</b>
              </button>
            ))}
          </div>
          <p className="lab">{t.subSize}</p>
          <Seg<SubSize> label={t.subSize} value={settings.subSize} onChange={(subSize) => onChange({ subSize })} options={[["s", t.sizeS], ["m", t.sizeM], ["l", t.sizeL], ["xl", t.sizeXl]]} />
          <p className="lab">{t.genQuality}</p>
          <Seg<Quality> label={t.genQuality} value={settings.quality} onChange={(quality) => onChange({ quality })} options={[["fast", t.genFast], ["accurate", t.genAccurate], ["best", t.genBest]]} />
          <p className="hint">{t.qualityHint}</p>
        </div>

        <div className="card">
          <h4>{t.translation}</h4>
          <Line label={t.lineTranslation}><Switch on={showTr} label={t.lineTranslation} onChange={onShowTr} /></Line>
          <button type="button" className="opt" onClick={onTargetLang}>
            <span>
              {t.translateTo}
              <small>{TRANSLATION_LANGS.find((l) => l.code === targetLang)?.labelNative ?? targetLang}</small>
            </span>
            <span className="chev go-chev"><Icon name="chevron-right" size={18} /></span>
          </button>
        </div>

        <div className="card">
          <h4>{t.spokenTitle}</h4>
          <p className="hint">{t.spokenHint}</p>
          <div className="langs">
            {SPEECH_LANGS.map((l) => (
              <button type="button" key={l.code} className={heard.has(l.code) ? "on" : ""} aria-pressed={heard.has(l.code)} onClick={() => toggleHeard(l.code)}>
                {heard.has(l.code) && <Icon name="check" size={14} weight={2.8} />}
                <bdi>{l.native}</bdi>
              </button>
            ))}
          </div>
          {pack(MULTI_MODELS.light, multiName.light)}
          {pack(MULTI_MODELS.strong, multiName.strong)}
          <p className="lab">{t.multiUse}</p>
          <Seg<MultiQuality> label={t.multiUse} value={settings.multi} onChange={(multi) => onChange({ multi })} options={[["light", multiName.light], ["strong", multiName.strong]]} />
          <p className="hint">{t.spokenWarn}</p>
        </div>

        <div className="card">
          <h4>{t.downloadsTitle}</h4>
          <p className="hint">{t.downloadsHint}</p>
          <div className="row pack">
            <span className="nm"><b>{t.dictPack}</b><small>{t.dictNote}</small></span>
            <span className="have"><Icon name="circle-check" size={17} weight={2.2} /> {t.builtIn}</span>
          </div>
          {(Object.keys(MODELS) as Quality[]).map((q) => pack(MODELS[q], fill(t.speechPack, { q: qualityName[q] })))}
        </div>

        <div className="card">
          <h4>{t.uiLanguage}</h4>
          <Seg label={t.uiLanguage} value={lang} onChange={setLang} options={[["fa", "فارسی"], ["en", "English"]]} />
        </div>

        <div className="card">
          <h4>{t.backup}</h4>
          <p className="hint">{t.backupHint}</p>
          <div className="two">
            <button type="button" className="black" onClick={exportBackup}>{t.backupExport}</button>
            <button type="button" className="soft" onClick={() => fileRef.current?.click()}>{t.backupRestore}</button>
          </div>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onRestore} />
          {msg && <p className={`hint${msg.ok ? "" : " bad"}`} role="status">{msg.text}</p>}
          </div>

        <div className="card">
          <h4>{t.storageTitle}</h4>
          {est && <p className="hint">{t.storageUsed}: <bdi>{formatBytes(est.usage) || "0 KB"} / {formatBytes(est.quota)}</bdi></p>}
          {APP && <p className="hint">{t.storageApp}</p>}
          {safe === true && !APP && <p className="hint">{t.storageSafe}</p>}
          {safe === false && !APP && (
            <>
              <p className="hint bad">{t.storageRisk}</p>
              <button type="button" className="soft wide" onClick={() => void protect()}>{t.storageProtect}</button>
            </>
          )}
        </div>
      </Page>

      <Sheet open={!!remove} title={t.removeModel} onClose={() => setRemove(null)}>
        <p className="hint center">{t.removeModelHint}</p>
        <div className="two">
          <button type="button" className="soft" onClick={() => setRemove(null)}>{t.libCancel}</button>
          <button type="button" className="black danger" onClick={() => { if (remove) void removeDownload(remove); setRemove(null); }}>{t.libYes}</button>
        </div>
      </Sheet>
    </>
  );
}
