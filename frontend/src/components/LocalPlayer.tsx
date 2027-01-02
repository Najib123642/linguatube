import { useEffect, useImperativeHandle, useRef, useCallback, type Ref } from "react";
import type { PlayerHandle } from "../player";

interface Props {
  src: string;
  onTimeUpdate: (time: number, isPlaying: boolean) => void;
  onEnded?: () => void;
  playbackRate?: number;
  /** Where to start (resume), in seconds. */
  startAt?: number;
  /** Another language, played in sync with this (then muted) video. */
  audioUrl?: string | null;
  /** For browsers that can switch the audio track themselves. */
  nativeTrack?: number | null;
  /** A tap on the picture (there are no built-in controls). */
  onTap?: () => void;
  /** Width / height of the picture, once known. */
  onRatio?: (ratio: number) => void;
  ref?: Ref<PlayerHandle>;
}

/** Plays a video/audio file picked from the device. Same contract as VideoPlayer. */
export default function LocalPlayer({ src, onTimeUpdate, onEnded, playbackRate = 1, startAt = 0, audioUrl = null, nativeTrack = null, onTap, onRatio, ref }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const rafRef = useRef<number | undefined>(undefined);
  const nudged = useRef(0);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const startRef = useRef(startAt);
  startRef.current = startAt;

  const stop = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = undefined;
  }, []);

  const tick = useCallback(() => {
    const v = videoRef.current;
    const a = audioRef.current;
    // keep the second audio glued to the picture. Not while it is still jumping: asking again
    // before the last jump has landed would leave it silent for ever on a slow phone
    const now = performance.now();
    if (v && a && !a.seeking && a.readyState >= 2 && now - nudged.current > 900 && Math.abs(a.currentTime - v.currentTime) > 0.3) {
      nudged.current = now;
      a.currentTime = v.currentTime;
    }
    if (v) onTimeUpdateRef.current(v.currentTime, true);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
  }, [playbackRate, src]);

  // native track switching (Safari)
  useEffect(() => {
    const list = (videoRef.current as any)?.audioTracks;
    if (!list || nativeTrack === null) return;
    for (let i = 0; i < list.length; i++) list[i].enabled = i === nativeTrack;
  }, [nativeTrack, src]);

  // second audio: video is muted, the audio element follows play / pause / seek / speed / volume
  useEffect(() => {
    const v = videoRef.current;
    const a = audioRef.current;
    if (!v || !a || !audioUrl) {
      if (v) v.muted = false;
      return;
    }
    v.muted = true;
    a.currentTime = v.currentTime;
    a.playbackRate = v.playbackRate;
    a.volume = v.volume;
    if (!v.paused) void a.play().catch(() => {});
    const sync = () => { a.currentTime = v.currentTime; };
    const onPlay = () => { sync(); void a.play().catch(() => {}); };
    const onPause = () => a.pause();
    const onRate = () => { a.playbackRate = v.playbackRate; };
    const onVol = () => {
      if (!v.muted) { // the user pressed the speaker: mute/unmute the audio, keep the picture silent
        v.muted = true;
        a.muted = !a.muted;
      }
      a.volume = v.volume;
    };
    v.addEventListener("play", onPlay);
    v.addEventListener("playing", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("waiting", onPause);
    v.addEventListener("seeked", sync);
    v.addEventListener("ratechange", onRate);
    v.addEventListener("volumechange", onVol);
    return () => {
      v.removeEventListener("play", onPlay);
      v.removeEventListener("playing", onPlay);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("waiting", onPause);
      v.removeEventListener("seeked", sync);
      v.removeEventListener("ratechange", onRate);
      v.removeEventListener("volumechange", onVol);
      a.pause();
      v.muted = false;
    };
  }, [audioUrl, src]);

  useImperativeHandle(
    ref,
    () => ({
      seek: (t: number) => {
        const v = videoRef.current;
        if (!v) return;
        v.currentTime = Math.max(0, t);
        onTimeUpdateRef.current(v.currentTime, !v.paused);
      },
      play: () => {
        void videoRef.current?.play().catch(() => {});
      },
      pause: () => videoRef.current?.pause(),
      duration: () => {
        const d = videoRef.current?.duration ?? 0;
        return Number.isFinite(d) ? d : 0;
      },
    }),
    [],
  );

  const handlePause = () => {
    stop();
    const v = videoRef.current;
    if (v) onTimeUpdateRef.current(v.currentTime, false);
  };

  return (
    <div className="player">
      {audioUrl && <audio ref={audioRef} src={audioUrl} preload="auto" />}
      <video
        ref={videoRef}
        src={src}
        disablePictureInPicture
        playsInline
        autoPlay
        onClick={onTap}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.playbackRate = playbackRate;
          if (v.videoWidth && v.videoHeight) onRatio?.(v.videoWidth / v.videoHeight);
          if (startRef.current > 3 && startRef.current < (v.duration || Infinity) - 3) {
            v.currentTime = startRef.current;
          }
        }}
        onPlay={() => {
          stop();
          tick();
        }}
        onPause={handlePause}
        onEnded={() => {
          handlePause();
          onEnded?.();
        }}
        onSeeked={() => {
          const v = videoRef.current;
          if (v && v.paused) onTimeUpdateRef.current(v.currentTime, false);
        }}
      />
    </div>
  );
}
