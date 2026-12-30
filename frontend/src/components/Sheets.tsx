/** The bottom sheets of the player and of adding videos. Each one stays mounted only while open. */
import { useEffect, useMemo, useRef, useState } from "react";
import type { TranscriptItem } from "../types";
import { TRANSLATION_LANGS } from "../types";
import { probeAudioTracks, type AudioTrackInfo } from "../audio/ffmpegExtract";
import { langName, langOfTag, trackForLang } from "../languages";
import { MODEL_MB, modelFor } from "../models";
import { useDownloads } from "../downloads";
import { downloadText, type Settings } from "../storage";
import { safeFileName } from "../srt";
import { formatTime } from "../utils";
import { parseClock } from "../subtitles";
import { useI18n } from "../contexts/I18nContext";
import { Item, Seg, Sheet, fill, useNum } from "../ui/kit";
import Icon from "../ui/Icon";

export function AddSheet({ onGallery, onMany, onLink, onClose }: { onGallery: () => void; onMany: () => void; onLink: () => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Sheet open title={t.addVideo} onClose={onClose}>
      <Item icon="image" label={t.gallery} note={t.galleryNote} onClick={onGallery} />
      <Item icon="list-plus" label={t.manyVideos} note={t.manyNote} onClick={onMany} />
      <Item icon="link" label="YouTube" note={t.linkNote} onClick={onLink} />
    </Sheet>
  );
}

export function LinkSheet({ error, onOpen, onClose }: { error: string; onOpen: (url: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  return (
    <Sheet open title={t.youtubeUrl} onClose={onClose}>
      <form className="field" onSubmit={(e) => { e.preventDefault(); if (url.trim()) onOpen(url.trim()); }}>
        <input value={url} onChange={(e) => setUrl(e.target.value)} dir="ltr" inputMode="url" placeholder="https://youtube.com/watch?v=…" aria-label={t.youtubeUrl} autoFocus />
        <button type="submit" className="black" disabled={!url.trim()}>{t.load}</button>
      </form>
      {error && <p className="hint center bad" role="alert">{error}</p>}
    </Sheet>
  );
}

/** Track name for people: its language if we know it, else what the file says. */
export function trackName(tr: AudioTrackInfo, n: number, fallback: string): string {
  const code = langOfTag(tr.lang);
  const name = code ? langName(code) : tr.lang ? tr.lang.toUpperCase() : "";
  const title = tr.title && !tr.title.toLowerCase().includes(name.toLowerCase() || " ") ? tr.title : "";
  return [name || `${fallback} ${n}`, title].filter(Boolean).join(" · ");
}

interface MakeProps {
  file: File;
  settings: Settings;
  initialLang: string;
  initialTrack: number | null;
  onStart: (lang: string, track?: number) => void;
  onMoreLanguages: () => void;
  onClose: () => void;
}

/** Which sound and which spoken language should the subtitles be made from. */
export function MakeSheet({ file, settings, initialLang, initialTrack, onStart, onMoreLanguages, onClose }: MakeProps) {
  const { t } = useI18n();
  const num = useNum();
  const downloads = useDownloads();
  const [tracks, setTracks] = useState<AudioTrackInfo[] | null>(null);
  const [lang, setLang] = useState(initialLang);
  const [track, setTrack] = useState<number | null>(initialTrack);

  useEffect(() => {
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

  const codes = [...new Set(["en", ...settings.heard, initialLang])];
  const model = modelFor(lang, settings.quality, settings.multi);
  const many = (tracks?.length ?? 0) > 1;

  return (
    <Sheet open title={t.genTitle} onClose={onClose}>
      {tracks === null && <p className="hint center" role="status">{t.probing}</p>}
      {many && (
        <>
          <p className="lab">{t.pickTrack}</p>
          <div className="radios" role="radiogroup" aria-label={t.pickTrack}>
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
                  if (code) setLang(code);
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
        <button type="button" onClick={onMoreLanguages}><Icon name="plus" size={14} /> {t.moreLangs}</button>
      </div>
      {!downloads.done.has(model) && <p className="hint">{fill(t.firstDownload, { n: num(MODEL_MB[model] ?? 80) })}</p>}
      <button
        type="button"
        className="black wide"
        disabled={tracks === null || (many && track === null)}
        onClick={() => onStart(lang, many ? track! : undefined)}
      >
        {t.genButton}
      </button>
    </Sheet>
  );
}

/** Several videos at once in the queue: ask the language one time for all of them. */
export function BulkSheet({ count, heard, onStart, onClose }: { count: number; heard: string[]; onStart: (lang: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const num = useNum();
  const [lang, setLang] = useState("en");
  return (
    <Sheet open title={fill(t.bulkTitle, { n: num(count) })} onClose={onClose}>
      <p className="lab">{t.spokenLang}</p>
      <div className="langs">
        {[...new Set(["en", ...heard])].map((c) => (
          <button type="button" key={c} className={lang === c ? "on" : ""} aria-pressed={lang === c} onClick={() => setLang(c)}>
            <bdi>{langName(c)}</bdi>
          </button>
        ))}
      </div>
      <button type="button" className="black wide" onClick={() => onStart(lang)}>{t.genButton}</button>
    </Sheet>
  );
}

interface AudioProps {
  tracks: AudioTrackInfo[];
  current: number;
  onSelect: (n: number) => void;
  progress: number | null;
  failed: boolean;
  onClose: () => void;
}

export function AudioSheet({ tracks, current, onSelect, progress, failed, onClose }: AudioProps) {
  const { t } = useI18n();
  const num = useNum();
  return (
    <Sheet open title={t.trackTitle} onClose={onClose}>
      <div className="radios" role="radiogroup" aria-label={t.trackTitle}>
        {tracks.map((tr, i) => (
          <button type="button" role="radio" aria-checked={current === tr.index} key={tr.index} className={`radio${current === tr.index ? " on" : ""}`} onClick={() => onSelect(tr.index)}>
            <i />
            <bdi>{trackName(tr, i + 1, t.trackWord)}</bdi>
          </button>
        ))}
      </div>
      {progress !== null && (
        <>
          <p className="hint" role="status">{t.trackPreparing} {num(Math.round(progress * 100))}٪</p>
          <i className="bar2"><u style={{ width: `${Math.round(progress * 100)}%` }} /></i>
        </>
      )}
      {failed && <p className="hint bad" role="alert">{t.trackFailed}</p>}
      <p className="hint">{t.trackSubsHint}</p>
    </Sheet>
  );
}

export function LangSheet({ value, onSelect, onClose }: { value: string; onSelect: (code: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Sheet open title={t.translateTo} onClose={onClose}>
      <div className="radios" role="radiogroup" aria-label={t.translateTo}>
        {TRANSLATION_LANGS.map((l) => (
          <button type="button" role="radio" aria-checked={value === l.code} key={l.code} className={`radio${value === l.code ? " on" : ""}`} onClick={() => onSelect(l.code)}>
            <i />
            <bdi>{l.labelNative}</bdi>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** Fix one sentence: its words, or when it starts. */
export function LineSheet({ item, index, onSave, onSetTime, onDelete, onClose }: {
  item: TranscriptItem;
  index: number;
  onSave: (index: number, text: string) => void;
  onSetTime: (index: number, shiftRest: boolean) => void;
  onDelete: (index: number) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const num = useNum();
  const [text, setText] = useState(item.text);
  return (
    <Sheet open title={`${t.editLine} · ${num(formatTime(item.start))}`} onClose={onClose}>
      <textarea className="area" rows={3} dir="auto" value={text} onChange={(e) => setText(e.target.value)} aria-label={t.editLine} />
      <button type="button" className="black wide" disabled={!text.trim()} onClick={() => { onSave(index, text.trim()); onClose(); }}>{t.editSave}</button>
      <div className="two">
        <button type="button" className="soft" title={t.setNowHint} onClick={() => { onSetTime(index, false); onClose(); }}>{t.setNow}</button>
        <button type="button" className="soft" title={t.setNowShiftHint} onClick={() => { onSetTime(index, true); onClose(); }}>{t.setNowShift}</button>
      </div>
      <p className="hint">{t.setNowHint}</p>
      <Item icon="trash-2" danger label={t.editDelete} onClick={() => { onDelete(index); onClose(); }} />
    </Sheet>
  );
}

/** Subtitles too early or too late, or spread over the wrong part of the video. */
export function SyncSheet({ transcript, offset, onOffset, onRetime, onClose }: {
  transcript: TranscriptItem[];
  offset: number;
  onOffset: (delta: number) => void;
  onRetime: (start: number, end: number) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const num = useNum();
  const last = transcript[transcript.length - 1];
  const [from, setFrom] = useState(() => formatTime(transcript[0]?.start ?? 0));
  const [to, setTo] = useState(() => formatTime(last ? last.start + last.duration : 0));
  const a = parseClock(from);
  const b = parseClock(to);
  return (
    <Sheet open title={t.syncLabel} onClose={onClose}>
      <div className="stepper" dir="ltr">
        <button type="button" className="rb" onClick={() => onOffset(-0.1)} aria-label={t.syncEarlier}>−</button>
        <b>{num(`${offset > 0 ? "+" : ""}${offset.toFixed(1)}`)}s</b>
        <button type="button" className="rb" onClick={() => onOffset(0.1)} aria-label={t.syncLater}>+</button>
      </div>
      <p className="hint">{t.retimeHint}</p>
      <div className="two times">
        <label className="field">{t.retimeFrom}<input value={from} onChange={(e) => setFrom(e.target.value)} inputMode="numeric" dir="ltr" /></label>
        <label className="field">{t.retimeTo}<input value={to} onChange={(e) => setTo(e.target.value)} inputMode="numeric" dir="ltr" /></label>
      </div>
      <button type="button" className="black wide" disabled={!(Number.isFinite(a) && Number.isFinite(b) && b > a)} onClick={() => { onRetime(a, b); onClose(); }}>{t.retimeApply}</button>
    </Sheet>
  );
}

export function ImportSheet({ onText, onFile, onClose }: { onText: (text: string) => boolean; onFile: (file: File) => Promise<boolean>; onClose: () => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <Sheet open title={t.importTitle} onClose={onClose}>
      <p className="hint">{t.importHint}</p>
      <textarea
        className="area"
        rows={5}
        dir="auto"
        value={text}
        onChange={(e) => { setText(e.target.value); setBad(false); }}
        placeholder={"0:00\nHello everyone\n0:04\nwelcome back"}
        aria-label={t.importTitle}
      />
      <div className="two">
        <button type="button" className="black" disabled={!text.trim()} onClick={() => (onText(text) ? onClose() : setBad(true))}>{t.importUse}</button>
        <button type="button" className="soft" onClick={() => fileRef.current?.click()}>{t.importFile}</button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".srt,.vtt,.txt,text/plain,text/vtt"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (await onFile(f)) onClose();
          else setBad(true);
        }}
      />
      {bad && <p className="hint bad" role="alert">{t.importError}</p>}
    </Sheet>
  );
}

type Mode = "src" | "tr" | "both";

/** The whole text: original, translation, or both line by line. */
export function TextSheet({ transcript, translations, targetLang, sourceLang, fileBase, current, playing, onToggle, onSkip, onLine, onClose }: {
  transcript: TranscriptItem[];
  translations: string[];
  targetLang: string;
  sourceLang: string;
  fileBase: string;
  /** Line being spoken, -1 before the first. */
  current: number;
  playing: boolean;
  onToggle: () => void;
  onSkip: (seconds: number) => void;
  onLine: (index: number) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const num = useNum();
  const same = targetLang === sourceLang;
  const [mode, setMode] = useState<Mode>(same ? "src" : "both");
  const [copied, setCopied] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const touched = useRef(0);
  const done = translations.filter(Boolean).length;
  const n = transcript.length;
  const langLabel = TRANSLATION_LANGS.find((l) => l.code === targetLang)?.labelNative ?? targetLang;

  // start just under the video, so it can be watched while reading
  const [top] = useState(() => {
    const root = document.querySelector(".ou")?.getBoundingClientRect();
    const video = document.querySelector(".ou .vcard")?.getBoundingClientRect();
    if (!root || !video || !video.height) return undefined;
    return Math.round(Math.min(video.bottom - root.top + 6, root.height * 0.46));
  });

  const text = useMemo(() => {
    const src = transcript.map((x) => x.text);
    if (mode === "src") return src.join("\n");
    if (mode === "tr") return transcript.map((_, i) => translations[i] || "").join("\n");
    return src.map((line, i) => (translations[i] ? `${line}\n${translations[i]}` : line)).join("\n\n");
  }, [mode, transcript, translations]);

  // follow the line being spoken, unless the reader has just scrolled away
  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>(`[data-t="${Math.max(0, current)}"]`);
    if (!box || !el || Date.now() - touched.current < 4000) return;
    box.scrollTo({ top: Math.max(0, el.offsetTop - box.offsetTop - box.clientHeight * 0.3), behavior: "smooth" });
  }, [current, mode]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const suffix = mode === "src" ? sourceLang : mode === "tr" ? targetLang : `${sourceLang}-${targetLang}`;

  return (
    <Sheet open className="text-sheet" modal={false} top={top} onClose={onClose}>
      <div className="tplay" dir="ltr">
        <button type="button" className="ib" onClick={() => onSkip(-10)} aria-label={t.back10}><Icon name="skip-back" size={20} /></button>
        <button type="button" className="ib main" onClick={onToggle} aria-label={t.playPause}><Icon name={playing ? "pause" : "play"} size={22} /></button>
        <button type="button" className="ib" onClick={() => onSkip(10)} aria-label={t.forward10}><Icon name="skip-forward" size={20} /></button>
        <button type="button" className="ib close" onClick={onClose} aria-label={t.close}><Icon name="x" size={20} /></button>
      </div>
      {!same && <Seg label={t.fullText} value={mode} onChange={setMode} options={[["src", langName(sourceLang)], ["tr", langLabel], ["both", t.ftBoth]]} />}
      {!same && mode !== "src" && done < n && <p className="hint" role="status">{fill(t.ftProgress, { done: num(done), n: num(n) })}</p>}
      <div className="tlines" ref={list} data-testid="fulltext-body" onTouchMove={() => (touched.current = Date.now())} onWheel={() => (touched.current = Date.now())}>
        {transcript.map((item, i) => (
          <button
            type="button"
            key={i}
            data-t={i}
            className={i === current ? "cur" : ""}
            onClick={() => {
              touched.current = 0;
              onLine(i);
            }}
          >
            {mode !== "tr" && <span dir="auto">{item.text}</span>}
            {mode !== "src" && translations[i] && <span className="tr" dir="auto">{translations[i]}</span>}
          </button>
        ))}
      </div>
      <div className="two">
        <button type="button" className="black" onClick={copy}>{copied ? t.ftCopied : t.ftCopy}</button>
        <button type="button" className="soft" onClick={() => downloadText(`${safeFileName(fileBase)}-${suffix}.txt`, text, "text/plain")}>{t.ftDownload}</button>
      </div>
    </Sheet>
  );
}
