/**
 * The player screen: the video (card or full screen), the subtitles under it, and the floating bar.
 * The video element never moves in the DOM, so switching to full screen does not restart it.
 */
import { useEffect, useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { TranscriptItem } from "../types";
import { SPEEDS, type Settings } from "../storage";
import type { AudioTrackInfo } from "../audio/ffmpegExtract";
import { formatTime } from "../utils";
import { tone } from "../languages";
import FullControls from "./FullControls";
import { useI18n } from "../contexts/I18nContext";
import { Seg, Switch, useNum } from "../ui/kit";
import Icon from "../ui/Icon";
import { Words, type WordTap } from "./Feed";
import { trackName } from "./Sheets";

interface Props {
  /** The player element (YouTube or local file), or null when no video is open. */
  player: ReactNode;
  youtube: boolean;
  title: string;
  ratio: number;
  stageRef: RefObject<HTMLDivElement | null>;
  full: boolean;
  writing: boolean;
  playing: boolean;
  time: number;
  duration: number;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
  showTr: boolean;
  onShowTr: (v: boolean) => void;
  hasText: boolean;
  line: TranscriptItem | null;
  lineIndex: number;
  word: number;
  translation?: string;
  saved: Set<string>;
  tracks: AudioTrackInfo[];
  track: number;
  onTrack: (n: number) => void;
  trackProgress: number | null;
  needsTrack: boolean;
  onPlayPause: () => void;
  onSeek: (t: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onWrite: () => void;
  onFull: () => void;
  onExitFull: () => void;
  onDrawer: () => void;
  onDetail: () => void;
  onAdd: () => void;
  onAudio: () => void;
  onWord: (tap: WordTap) => void;
  onCloseWord: () => void;
  /** Colour order of the languages in this video's lines. */
  tones: string[];
  /** The word card shown inside full screen. */
  wordPill: ReactNode;
  /** Everything under the video: subtitles, writing practice, or the empty state. */
  children: ReactNode;
}

/** Size of the full-screen surface; turned a quarter when an upright phone should show it sideways. */
function useStage(full: boolean, land: boolean) {
  const [size, setSize] = useState({ w: 0, h: 0, turn: false });
  useLayoutEffect(() => {
    if (!full) return;
    const measure = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const turn = land && H > W && window.matchMedia("(pointer: coarse)").matches;
      setSize({ w: turn ? H : W, h: turn ? W : H, turn });
    };
    measure();
    window.addEventListener("resize", measure);
    document.addEventListener("fullscreenchange", measure);
    return () => {
      window.removeEventListener("resize", measure);
      document.removeEventListener("fullscreenchange", measure);
    };
  }, [full, land]);
  return size;
}

export default function PlayScreen(p: Props) {
  const { t } = useI18n();
  const num = useNum();
  const { settings, onSettings, full } = p;
  const size = useStage(full, settings.land);
  const [menu, setMenu] = useState(false);
  const [controls, setControls] = useState(true);
  const wide = size.w > size.h;
  const ratio = Math.max(1.2, Math.min(2.4, p.ratio));

  useEffect(() => {
    if (!full) setMenu(false);
    else setControls(true);
  }, [full]);

  const openMenu = () => {
    // nothing may sit on a playing YouTube video, so it waits while the menu is open
    if (!menu && p.youtube && p.playing) p.onPlayPause();
    setMenu((v) => !v);
    setControls(true);
  };

  const stageStyle: CSSProperties | undefined = full
    ? {
        width: size.w,
        height: size.h,
        transform: `translate(-50%, -50%)${size.turn ? " rotate(90deg)" : ""}`,
        ["--w" as string]: `${size.w}px`,
        ["--h" as string]: `${size.h}px`,
        ["--vh" as string]: `${Math.min(size.w / p.ratio, size.h * 0.6)}px`,
      }
    : undefined;

  const fr = (label: string, control: ReactNode) => (
    <div className="fr">
      <span>{label}</span>
      {control}
    </div>
  );

  const tapWord = (e: React.MouseEvent) => {
    const w = (e.target as HTMLElement).closest<HTMLElement>("[data-word]");
    if (w?.dataset.word) p.onWord({ word: w.dataset.word, line: Number(w.dataset.line), index: Number(w.dataset.index) });
  };

  const seekBar = (
    <input
      className="seek"
      type="range"
      dir="ltr"
      min={0}
      max={Math.max(1, Math.round(p.duration))}
      step={0.5}
      value={Math.min(p.time, p.duration || 1)}
      onChange={(e) => p.onSeek(Number(e.target.value))}
      aria-label={t.seek}
      aria-valuetext={formatTime(p.time)}
      style={{ ["--p" as string]: `${p.duration ? Math.min(100, (p.time / p.duration) * 100) : 0}%` }}
    />
  );

  return (
    <>
      <header className="top">
        <button type="button" className="ib" onClick={p.onDrawer} aria-label={t.recentTitle}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 9h18M3 16h12" /></svg>
        </button>
        <button type="button" className="ttl" onClick={p.onDetail}>
          <b dir="auto">{p.title}</b>
          {p.player && <Icon name="chevron-down" size={14} weight={2.4} />}
        </button>
        <button type="button" className="ib" onClick={p.onAdd} aria-label={t.addVideo}><Icon name="square-pen" /></button>
        <button type="button" className="ib" onClick={p.onDetail} aria-label={t.more} disabled={!p.player}><Icon name="ellipsis-vertical" /></button>
      </header>

      {p.player && (
        <div ref={p.stageRef} className={`fbox${full ? " full" : ""}`}>
          <div className={`fstage${full ? (wide ? " wide" : " tall") : ""}${full && settings.fill && wide && !p.youtube ? " fill" : ""}${p.youtube ? " yt" : ""}${full && controls && !p.youtube ? " ctl" : ""}`} style={stageStyle}>
            <div className={`vcard${p.youtube ? " yt" : ""}`} style={full ? undefined : { aspectRatio: String(p.youtube ? 16 / 9 : ratio) }}>
              {p.player}
              {!full && !p.youtube && !p.writing && (
                <button type="button" className="exp" onClick={p.onFull} aria-label={t.fullscreen}><Icon name="maximize-2" size={16} weight={2.2} /></button>
              )}
            </div>
            {full && (
              <>
                {!p.youtube && (
                  <FullControls
                    playing={p.playing}
                    time={p.time}
                    duration={p.duration}
                    turned={size.turn}
                    shown={controls}
                    onShown={setControls}
                    covered={menu || !!p.wordPill}
                    onPlayPause={p.onPlayPause}
                    onSeek={p.onSeek}
                    onUncover={() => {
                      setMenu(false);
                      p.onCloseWord();
                    }}
                  />
                )}
                {(controls || menu || p.youtube) && (
                  <>
                    <button type="button" className="fb back" onClick={p.onExitFull} aria-label={t.back}><Icon name="arrow-left" size={22} weight={2.2} /></button>
                    <button type="button" className="fb menu" onClick={openMenu} aria-label={t.menu} aria-expanded={menu}><Icon name="menu" size={22} weight={2.2} /></button>
                  </>
                )}
                {settings.showSubs && p.line && (
                  <div className="fsub" onClick={tapWord}>
                    <div className={`ln cur${tone(p.tones, p.line.lang)}`}>
                      <div className="en" dir="auto"><Words text={p.line.text} line={p.lineIndex} active={p.word} saved={p.saved} /></div>
                      {p.translation && <div className="tr" dir="auto">{p.translation}</div>}
                    </div>
                  </div>
                )}
                {p.wordPill}
                {menu && (
                  <div className="fmenu" dir="auto">
                    <div className="fplay">
                      <button type="button" className="ib" onClick={p.onPrev} aria-label={t.prevLine} disabled={!p.hasText}><Icon name="skip-back" size={20} /></button>
                      <button type="button" className="go" onClick={p.onPlayPause} aria-label={t.playPause}><Icon name={p.playing ? "pause" : "play"} size={18} /></button>
                      <button type="button" className="ib" onClick={p.onNext} aria-label={t.nextLine} disabled={!p.hasText}><Icon name="skip-forward" size={20} /></button>
                      <span dir="ltr">{num(formatTime(p.time))}</span>
                    </div>
                    {seekBar}
                    {fr(t.speed, <Seg label={t.speed} value={settings.speed} onChange={(speed) => onSettings({ speed })} options={SPEEDS.map((s) => [s, num(s)])} />)}
                    {p.tracks.length > 1 && (
                      <>
                        {fr(t.audioShort, <Seg label={t.trackTitle} value={p.track} onChange={p.onTrack} options={p.tracks.map((tr, i) => [tr.index, trackName(tr, i + 1, t.trackWord)])} />)}
                        {p.trackProgress !== null && <p className="hint" role="status">{t.trackPreparing} {num(Math.round(p.trackProgress * 100))}٪</p>}
                      </>
                    )}
                    {fr(t.subtitles, <Switch on={settings.showSubs} label={t.subtitles} onChange={(showSubs) => onSettings({ showSubs })} />)}
                    {fr(t.translation, <Switch on={p.showTr} label={t.translation} onChange={p.onShowTr} />)}
                    {fr(t.loopLine, <Switch on={settings.repeat} label={t.loopLine} onChange={(repeat) => onSettings({ repeat })} />)}
                    {fr(t.viewShape, <Seg label={t.viewShape} value={settings.land ? 1 : 0} onChange={(v) => onSettings({ land: v === 1 })} options={[[1, t.landscape], [0, t.portrait]]} />)}
                    {wide && !p.youtube && fr(t.viewFit, <Seg label={t.viewFit} value={settings.fill ? 1 : 0} onChange={(v) => onSettings({ fill: v === 1 })} options={[[1, t.fitFill], [0, t.fitAll]]} />)}
                    {fr(t.subSize, <Seg label={t.subSize} value={settings.subSize} onChange={(subSize) => onSettings({ subSize })} options={[["s", t.sizeS], ["m", t.sizeM], ["l", t.sizeL], ["xl", t.sizeXl]]} />)}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {p.player && !p.writing && seekBar}
      {p.player && !p.writing && p.tracks.length > 1 && (
        <button type="button" className={`aud${p.needsTrack ? " alert" : ""}`} onClick={p.onAudio}>
          <Icon name="audio-lines" size={15} />
          {p.trackProgress !== null
            ? `${t.trackPreparing} ${num(Math.round(p.trackProgress * 100))}٪`
            : <>{t.audioShort}: <bdi>{trackName(p.tracks.find((x) => x.index === p.track) ?? p.tracks[0], p.track + 1, t.trackWord)}</bdi></>}
          <Icon name="chevron-down" size={13} />
        </button>
      )}

      {p.children}

      {p.player && !p.writing && (
        <div className="bar">
          <button type="button" className="rb" aria-label={t.speed} onClick={() => onSettings({ speed: SPEEDS[(SPEEDS.indexOf(settings.speed) + 1) % SPEEDS.length] })}>
            {num(settings.speed)}×
          </button>
          <div className="mid">
            <button type="button" className="ib" onClick={p.onPrev} aria-label={p.hasText ? t.prevLine : t.back10}><Icon name="skip-back" size={20} /></button>
            <span>{num(formatTime(p.time))} / {num(formatTime(p.duration))}</span>
            <button type="button" className="ib" onClick={p.onNext} aria-label={p.hasText ? t.nextLine : t.forward10}><Icon name="skip-forward" size={20} /></button>
          </div>
          <button type="button" className="rb" onClick={p.onWrite} disabled={!p.hasText} aria-label={t.writeThis}><Icon name="pencil" size={18} /></button>
          <button type="button" className="go" data-play={p.playing ? "pause" : "play"} onClick={p.onPlayPause} aria-label={t.playPause}>
            <Icon name={p.playing ? "pause" : "play"} size={19} />
          </button>
        </div>
      )}
    </>
  );
}
