import { useEffect, useImperativeHandle, useRef, useCallback, type Ref } from "react";
import type { PlayerHandle } from "../player";

interface Props {
  src: string;
  onTimeUpdate: (time: number, isPlaying: boolean) => void;
  onEnded?: () => void;
  playbackRate?: number;
  /** Where to start (resume), in seconds. */
  startAt?: number;
  ref?: Ref<PlayerHandle>;
}

/** Plays a video/audio file picked from the device. Same contract as VideoPlayer. */
export default function LocalPlayer({ src, onTimeUpdate, onEnded, playbackRate = 1, startAt = 0, ref }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number | undefined>(undefined);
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
    if (v) onTimeUpdateRef.current(v.currentTime, true);
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => stop, [stop]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = playbackRate;
  }, [playbackRate, src]);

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
    }),
    [],
  );

  const handlePause = () => {
    stop();
    const v = videoRef.current;
    if (v) onTimeUpdateRef.current(v.currentTime, false);
  };

  return (
    <div>
      <video
        ref={videoRef}
        src={src}
        controls
        controlsList="nofullscreen"
        disablePictureInPicture
        playsInline
        autoPlay
        style={{ width: "100%", height: "100%", background: "#000" }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.playbackRate = playbackRate;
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
