/**
 * Full screen over a video from the device: a tap shows or hides play, ±10 seconds and the progress
 * line; a double tap on either side jumps. (A YouTube player keeps its own controls: nothing may cover it.)
 */
import { useEffect, useRef, useState } from "react";
import { formatTime } from "../utils";
import { useI18n } from "../contexts/I18nContext";
import { useNum } from "../ui/kit";
import Icon from "../ui/Icon";

interface Props {
  playing: boolean;
  time: number;
  duration: number;
  /** The stage is drawn a quarter turned: "along the video" is then down the screen. */
  turned: boolean;
  shown: boolean;
  onShown: (v: boolean) => void;
  /** Something else is open on top: stay out of the way. */
  covered: boolean;
  onPlayPause: () => void;
  onSeek: (time: number) => void;
  /** A tap while something else is open. */
  onUncover: () => void;
}

export default function FullControls({ playing, time, duration, turned, shown, onShown, covered, onPlayPause, onSeek, onUncover }: Props) {
  const { t } = useI18n();
  const num = useNum();
  const [drag, setDrag] = useState<number | null>(null);
  const [touched, setTouched] = useState(0);
  const [jump, setJump] = useState<{ by: number; n: number } | null>(null);
  const last = useRef({ at: 0, side: 0 });

  // they leave by themselves while the video runs
  useEffect(() => {
    if (!shown || !playing || drag !== null || covered) return;
    const timer = window.setTimeout(() => onShown(false), 3500);
    return () => window.clearTimeout(timer);
  }, [shown, playing, drag, covered, touched, onShown]);

  /** Where along the element the finger is, 0..1. */
  const along = (e: React.PointerEvent | React.MouseEvent, el: Element) => {
    const r = el.getBoundingClientRect();
    const p = turned ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return Math.max(0, Math.min(1, p));
  };
  const clamp = (x: number) => Math.max(0, Math.min(duration || x, x));
  const skip = (by: number) => {
    onSeek(clamp(time + by));
    setTouched((n) => n + 1);
  };

  const tap = (e: React.MouseEvent) => {
    if (covered) return onUncover();
    const p = along(e, e.currentTarget);
    const side = p < 0.34 ? -1 : p > 0.66 ? 1 : 0;
    const now = performance.now();
    if (side && side === last.current.side && now - last.current.at < 320) {
      last.current.at = now; // a third tap jumps again
      skip(side * 10);
      setJump((j) => ({ by: side * 10, n: (j?.n ?? 0) + 1 }));
      onShown(true);
      return;
    }
    last.current = { at: now, side };
    onShown(!shown);
  };

  const scrub = (e: React.PointerEvent<HTMLDivElement>, end = false) => {
    if (!duration) return;
    const to = along(e, e.currentTarget) * duration;
    setDrag(end ? null : to);
    onSeek(to);
  };

  const at = drag ?? time;
  const percent = duration ? Math.min(100, (at / duration) * 100) : 0;

  return (
    <>
      <div className="ftap" onClick={tap} data-testid="full-tap" />
      {jump && (
        <span className={`fjump${jump.by < 0 ? " back10" : ""}`} key={jump.n} aria-hidden="true" dir="ltr">
          {jump.by < 0 ? "−" : "+"}
          {num(10)}
        </span>
      )}
      {shown && !covered && (
        <>
          <div className="fmid" dir="ltr" role="group" aria-label={t.playerControls}>
            <button type="button" onClick={() => skip(-10)} aria-label={t.back10}><Icon name="rotate-ccw" size={32} weight={1.6} /><small>{num(10)}</small></button>
            <button type="button" className="big" onClick={() => { onPlayPause(); setTouched((n) => n + 1); }} aria-label={t.playPause}>
              <Icon name={playing ? "pause" : "play"} size={30} />
            </button>
            <button type="button" onClick={() => skip(10)} aria-label={t.forward10}><Icon name="rotate-cw" size={32} weight={1.6} /><small>{num(10)}</small></button>
          </div>
          <div className="fprog" dir="ltr">
            <span>{num(formatTime(at))}</span>
            <div
              className={`fbar${drag !== null ? " drag" : ""}`}
              role="slider"
              tabIndex={0}
              aria-label={t.seek}
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(at)}
              aria-valuetext={formatTime(at)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                scrub(e);
              }}
              onPointerMove={(e) => drag !== null && scrub(e)}
              onPointerUp={(e) => scrub(e, true)}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") skip(-5);
                if (e.key === "ArrowRight") skip(5);
              }}
            >
              <i><u style={{ width: `${percent}%` }} /></i>
              <b style={{ left: `${percent}%` }}>{drag !== null && <em>{num(formatTime(at))}</em>}</b>
            </div>
            <span>{num(formatTime(duration))}</span>
          </div>
        </>
      )}
    </>
  );
}
