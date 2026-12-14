import { useEffect, useRef, useCallback } from "react";

interface Props {
  src: string;
  onTimeUpdate: (time: number, isPlaying: boolean) => void;
  seekTo: number | null;
  playbackRate?: number;
}

/** Plays a video/audio file picked from the device. Same contract as VideoPlayer. */
export default function LocalPlayer({ src, onTimeUpdate, seekTo, playbackRate = 1 }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const rafRef = useRef<number | undefined>(undefined);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;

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

  useEffect(() => {
    if (seekTo !== null && videoRef.current) videoRef.current.currentTime = seekTo;
  }, [seekTo]);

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
        playsInline
        autoPlay
        style={{ width: "100%", height: "100%", background: "#000" }}
        onPlay={() => {
          stop();
          tick();
        }}
        onPause={handlePause}
        onEnded={handlePause}
        onSeeked={() => {
          const v = videoRef.current;
          if (v && v.paused) onTimeUpdateRef.current(v.currentTime, false);
        }}
      />
    </div>
  );
}
