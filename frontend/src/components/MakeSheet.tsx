/** Choosing how the text is made from a video, hearing one sentence again, and comparing old with new. */
import { useEffect, useState } from "react";
import type { TranscriptItem } from "../types";
import { TRANSLATION_LANGS } from "../types";
import { probeAudioTracks, type AudioTrackInfo } from "../audio/ffmpegExtract";
import { AUTO, MIX, SPEECH_LANGS, detects, langName, langOfTag, trackForLang } from "../languages";
import { HOSTED, MODELS, MODEL_MB, MULTI_MODELS, isHeavy, lowMemory, modelFor } from "../models";
import { APP } from "../app";
import { useDownloads } from "../downloads";
import type { Settings } from "../storage";
import { hearClip, plainWords, type Change } from "../redo";
import { useI18n } from "../contexts/I18nContext";
import { Line, Seg, Sheet, Switch, fill, useNum } from "../ui/kit";
import Icon from "../ui/Icon";
import { formatTime } from "../utils";
import { LangGrid, trackName } from "./Sheets";

const SHORT_KEY = "linguatube_short_lines";
const wantsShort = () => {
  try {
    return localStorage.getItem(SHORT_KEY) === "1";
  } catch {
    return false;
  }
};

const allowed = (lang: string) =>
  lang === "en" ? [...Object.values(MODELS), ...Object.values(MULTI_MODELS)] : Object.values(MULTI_MODELS);

/** The website brings some models itself: nothing to fetch by hand. */
const comesWithSite = (model: string) => !APP && HOSTED.includes(model);

/** Which language to translate to: one row that opens into tiles. */
function TranslatePick({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const now = TRANSLATION_LANGS.find((l) => l.code === value);
  return (
    <div className={`trpick${open ? " open" : ""}`}>
      <button type="button" className="trrow" aria-expanded={open} aria-label={t.translateTo} onClick={() => setOpen((v) => !v)}>
        <span className="tri"><Icon name="languages" size={18} /></span>
        <bdi>{now ? now.labelNative : t.trNone}</bdi>
        <Icon name="chevron-down" size={16} weight={2.4} />
      </button>
      {open && (
        <LangGrid
          value={value}
          none={t.trNone}
          onSelect={(code) => {
            onChange(code);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/** The speech models that can write this language, with their size and whether they are already here. */
function ModelList({ lang, value, onChange }: { lang: string; value: string; onChange: (model: string) => void }) {
  const { t } = useI18n();
  const num = useNum();
  const { done, busy } = useDownloads();
  const names: Record<string, string> = {
    [MODELS.fast]: t.genFast,
    [MODELS.accurate]: t.genAccurate,
    [MODELS.best]: t.genBest,
    [MULTI_MODELS.light]: t.multiLight,
    [MULTI_MODELS.strong]: t.multiStrong,
  };
  const row = (model: string) => (
    <button type="button" role="radio" aria-checked={value === model} key={model} className={`radio${value === model ? " on" : ""}`} onClick={() => onChange(model)} data-model={model}>
      <i />
      <span className="model">
        <span>{names[model]}</span>
        <small>
          <bdi>{num(MODEL_MB[model])} MB</bdi> · {done.has(model) ? t.modelReady : busy[model] !== undefined ? <bdi>{num(busy[model])}%</bdi> : comesWithSite(model) ? t.hosted : t.modelGet}
        </small>
      </span>
    </button>
  );
  return (
    <div className="models" role="radiogroup" aria-label={t.modelLab}>
      {lang === "en" && (
        <>
          <p className="hint">{t.modelEn}</p>
          {Object.values(MODELS).map(row)}
          <p className="hint">{t.modelMulti}</p>
        </>
      )}
      {Object.values(MULTI_MODELS).map(row)}
      {isHeavy(value) && lowMemory() && <p className="hint bad" role="alert">{t.modelHeavy}</p>}
    </div>
  );
}

/** For another try: a stronger model than the one used (one already on the phone if there is one).
 *  On a phone with little memory the large ones are not chosen for the person. */
function stronger(lang: string, used: string, done: Set<string>): string {
  const ladder = lang === "en" ? [MODELS.fast, MODELS.accurate, MODELS.best] : Object.values(MULTI_MODELS);
  const at = ladder.indexOf(used);
  if (at < 0) return used; // a choice from the other group: leave it
  const above = ladder.slice(at + 1).filter((m) => !(isHeavy(m) && lowMemory()));
  const here = [...above].reverse().find((m) => done.has(m));
  if (here) return here;
  return above.length && navigator.onLine ? above[0] : used;
}

export interface MakeChoice {
  lang: string;
  track?: number;
  model: string;
  short: boolean;
  /** Language to translate to; "" = no translation. */
  translate: string;
  awake: boolean;
}

interface MakeProps {
  title: string;
  /** null: several videos at once, their sound tracks are chosen automatically. */
  file: File | null;
  settings: Settings;
  initialLang: string;
  initialTrack: number | null;
  initialModel?: string;
  targetLang: string;
  showTr: boolean;
  /** Recognising again: the present text is kept aside. */
  again?: boolean;
  onStart: (choice: MakeChoice) => void;
  onClose: () => void;
}

export function MakeSheet({ title, file, settings, initialLang, initialTrack, initialModel, targetLang, showTr, again, onStart, onClose }: MakeProps) {
  const { t } = useI18n();
  const num = useNum();
  const { done } = useDownloads();
  const [tracks, setTracks] = useState<AudioTrackInfo[] | null>(file ? null : []);
  const [lang, setLang] = useState(initialLang);
  const [track, setTrack] = useState<number | null>(initialTrack);
  const [picked, setPicked] = useState("");
  const [allLangs, setAllLangs] = useState(false);
  const [short, setShort] = useState(wantsShort);
  const [translate, setTranslate] = useState(showTr ? targetLang : "");
  const [awake, setAwake] = useState(settings.awake);

  useEffect(() => {
    if (!file) return;
    let dead = false;
    probeAudioTracks(file)
      .then((list) => {
        if (dead) return;
        setTracks(list);
        setTrack((x) => x ?? (list.length > 1 ? trackForLang(list, initialLang) : null));
      })
      .catch(() => !dead && setTracks([]));
    return () => {
      dead = true;
    };
  }, [file, initialLang]);

  const usual = initialModel && allowed(lang).includes(initialModel) ? initialModel : modelFor(lang, settings.quality, settings.multi);
  const model = allowed(lang).includes(picked) ? picked : again ? stronger(lang, usual, done) : usual;
  const many = (tracks?.length ?? 0) > 1;
  const codes = allLangs ? SPEECH_LANGS.map((l) => l.code) : [...new Set(["en", ...settings.heard, initialLang, lang])].filter((c) => !detects(c));
  const offline = !done.has(model) && !navigator.onLine;

  const start = () => {
    try {
      localStorage.setItem(SHORT_KEY, short ? "1" : "0");
    } catch {
      /* ignore */
    }
    onStart({ lang, track: many ? track! : undefined, model, short, translate, awake });
  };

  return (
    <Sheet open title={title} onClose={onClose} className="make">
      {again && <p className="hint">{t.redoHint}</p>}
      {tracks === null && <p className="hint center" role="status">{t.probing}</p>}
      {many && (
        <>
          <p className="lab">{t.pickTrack}</p>
          <div role="radiogroup" aria-label={t.pickTrack}>
            {tracks!.map((tr, i) => (
              <button
                type="button"
                role="radio"
                aria-checked={track === tr.index}
                key={tr.index}
                className={`radio${track === tr.index ? " on" : ""}`}
                onClick={() => {
                  setTrack(tr.index);
                  const code = langOfTag(tr.lang);
                  if (code && !detects(lang)) setLang(code);
                }}
              >
                <i />
                <bdi>{trackName(tr, i + 1, t.trackWord)}</bdi>
              </button>
            ))}
          </div>
        </>
      )}

      <p className="lab">{t.spokenLang}</p>
      <div className="langs">
        {[AUTO, MIX].map((c) => (
          <button type="button" key={c} className={lang === c ? "on" : ""} aria-pressed={lang === c} data-lang={c} onClick={() => setLang(c)}>
            <Icon name={c === AUTO ? "audio-lines" : "languages"} size={14} /> {c === AUTO ? t.langAuto : t.langMix}
          </button>
        ))}
        {codes.map((c) => (
          <button
            type="button"
            key={c}
            className={lang === c ? "on" : ""}
            aria-pressed={lang === c}
            onClick={() => {
              setLang(c);
              const found = tracks && tracks.length > 1 ? trackForLang(tracks, c) : null;
              if (found !== null) setTrack(found);
            }}
          >
            <bdi>{langName(c)}</bdi>
          </button>
        ))}
        {!allLangs && (
          <button type="button" onClick={() => setAllLangs(true)}><Icon name="plus" size={14} /> {t.moreLangs}</button>
        )}
      </div>

      {detects(lang) && <p className="hint">{lang === AUTO ? t.autoHint : t.mixHint}</p>}

      <p className="lab">{t.translateTo}</p>
      <TranslatePick value={translate} onChange={setTranslate} />

      <p className="lab">{t.modelLab}</p>
      <ModelList lang={lang} value={model} onChange={setPicked} />

      <p className="lab">{t.linesLab}</p>
      <Seg label={t.linesLab} value={short ? "short" : "normal"} onChange={(v) => setShort(v === "short")} options={[["normal", t.linesNormal], ["short", t.linesShort]]} />
      <Line label={t.keepAwake}><Switch on={awake} label={t.keepAwake} onChange={setAwake} /></Line>

      {!done.has(model) && (offline || !comesWithSite(model)) && <p className={`hint${offline ? " bad" : ""}`}>{offline ? t.makeNeedNet : fill(t.firstDownload, { n: num(MODEL_MB[model]) })}</p>}
      <div className="foot">
        <button type="button" className="black wide start" disabled={tracks === null || (many && track === null) || offline} onClick={start}>
          {t.makeGo}
        </button>
      </div>
    </Sheet>
  );
}

/* ── one sentence again ── */

/** Words of `text` that are not in `other`, marked. */
function Marked({ text, other }: { text: string; other: string }) {
  const known = new Set(plainWords(other));
  return (
    <p className="en" dir="auto">
      {text.split(/\s+/).filter(Boolean).map((w, i) => {
        const [plain] = plainWords(w);
        return plain && !known.has(plain) ? <mark key={i}>{w} </mark> : <span key={i}>{w} </span>;
      })}
    </p>
  );
}

export function RelineSheet({ item, file, lang, track, used, settings, busy, onPlay, onTake, onAll, onClose }: {
  item: TranscriptItem;
  file: File;
  lang: string;
  track: number | null;
  /** The model that wrote the present text, if known. */
  used?: string;
  settings: Settings;
  /** Subtitles are being made right now: one model at a time. */
  busy: boolean;
  onPlay: () => void;
  onTake: (text: string) => void;
  onAll: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const num = useNum();
  const { done } = useDownloads();
  const [picked, setPicked] = useState("");
  const [step, setStep] = useState<number | "listen" | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const model = picked || stronger(lang, used && allowed(lang).includes(used) ? used : modelFor(lang, settings.quality, settings.multi), done);
  const same = heard !== null && plainWords(heard).join(" ") === plainWords(item.text).join(" ");

  const run = async () => {
    setFailed(false);
    setHeard(null);
    setStep("listen");
    try {
      setHeard(await hearClip({ file, model, lang, track, start: item.start, end: item.start + item.duration }, setStep));
    } catch {
      setFailed(true);
    }
    setStep(null);
  };

  return (
    <Sheet open title={`${t.redoLine} · ${num(formatTime(item.start))}`} onClose={onClose} className="make">
      <p className="hint">{t.redoOld}</p>
      <p className="en old" dir="auto">{item.text}</p>
      <button type="button" className="soft wide" onClick={onPlay}>{t.playLine}</button>
      {heard !== null && (
        <>
          <p className="hint">{t.redoNew}</p>
          {heard ? <Marked text={heard} other={item.text} /> : <p className="hint bad">{t.redoNothing}</p>}
          {same && <p className="hint">{t.redoSame}</p>}
          {!!heard && !same && (
            <div className="two">
              <button type="button" className="black" onClick={() => { onTake(heard); onClose(); }}>{t.redoTake}</button>
              <button type="button" className="soft" onClick={onClose}>{t.redoKeep}</button>
            </div>
          )}
        </>
      )}
      <p className="lab">{t.modelLab}</p>
      <ModelList lang={lang} value={model} onChange={setPicked} />
      {failed && <p className="hint bad" role="alert">{t.redoFail}</p>}
      {busy && <p className="hint bad">{t.redoBusy}</p>}
      {step !== null && <p className="hint" role="status">{step === "listen" ? t.redoListening : fill(t.redoLoading, { n: num(step) })}</p>}
      <button type="button" className="black wide start" disabled={busy || step !== null || (!done.has(model) && !navigator.onLine)} onClick={() => void run()}>
        {t.redoHear}
      </button>
      <button type="button" className="soft wide" onClick={onAll}>{t.redoAll}</button>
    </Sheet>
  );
}

/* ── old and new side by side ── */

export function CompareSheet({ changes, onJump, onBack, onKeep, onClose }: {
  changes: Change[];
  onJump: (index: number) => void;
  onBack: () => void;
  onKeep: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const num = useNum();
  return (
    <Sheet open title={t.cmpTitle} onClose={onClose} className="make">
      {changes.slice(0, 200).map((c) => (
        <button type="button" key={c.index} className="change" onClick={() => onJump(c.index)}>
          <small><bdi>{num(formatTime(c.time))}</bdi></small>
          <span className="was" dir="auto">{c.before}</span>
          <Marked text={c.after} other={c.before} />
        </button>
      ))}
      <div className="foot two">
        <button type="button" className="black" onClick={onKeep}>{t.cmpKeep}</button>
        <button type="button" className="soft" onClick={onBack}>{t.cmpBack}</button>
      </div>
    </Sheet>
  );
}
