import { useEffect, useImperativeHandle, useRef, useCallback, type Ref } from "react";
import type { PlayerHandle } from "../player";

interface Props {
  videoId: string;
  onTimeUpdate: (time: number, isPlaying: boolean) => void;
  onEnded?: () => void;
  playbackRate?: number;
  /** Where to start (resume), in seconds. */
  startAt?: number;
  ref?: Ref<PlayerHandle>;
}

declare global {
  interface Window {
    YT: typeof YT;
    onYouTubeIframeAPIReady: (() => void) | undefined;
  }
}

let apiLoaded = false;
let apiReady = false;
const readyCallbacks: (() => void)[] = [];

function loadYouTubeAPI(): Promise<void> {
  return new Promise((resolve) => {
    if (apiReady) {
      resolve();
      return;
    }

    readyCallbacks.push(resolve);

    if (!apiLoaded) {
      apiLoaded = true;
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);

      window.onYouTubeIframeAPIReady = () => {
        apiReady = true;
        readyCallbacks.forEach((cb) => cb());
        readyCallbacks.length = 0;
      };
    }
  });
}

export default function VideoPlayer({ videoId, onTimeUpdate, onEnded, playbackRate = 1, startAt = 0, ref }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YT.Player | null>(null);
  const rafRef = useRef<number | undefined>(undefined);
  const playingRef = useRef(false);
  const onTimeUpdateRef = useRef(onTimeUpdate);

  // Keep the callback ref in sync without causing effect re-runs
  onTimeUpdateRef.current = onTimeUpdate;
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const startRef = useRef(startAt);
  startRef.current = startAt;
  const rateRef = useRef(playbackRate);
  rateRef.current = playbackRate;

  useImperativeHandle(
    ref,
    () => ({
      seek: (t: number) => {
        const p = playerRef.current;
        if (!p || typeof p.seekTo !== "function") return;
        p.seekTo(Math.max(0, t), true);
        if (!playingRef.current) onTimeUpdateRef.current(Math.max(0, t), false);
      },
      play: () => playerRef.current?.playVideo?.(),
      pause: () => playerRef.current?.pauseVideo?.(),
      duration: () => {
        const d = Number(playerRef.current?.getDuration?.() ?? 0);
        return Number.isFinite(d) ? d : 0;
      },
    }),
    [],
  );

  const stopTracking = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = undefined;
    }
  }, []);

  const startTimeTracking = useCallback(() => {
    stopTracking();

    const tick = () => {
      if (
        playerRef.current &&
        typeof playerRef.current.getCurrentTime === "function"
      ) {
        onTimeUpdateRef.current(playerRef.current.getCurrentTime(), playingRef.current);
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [stopTracking]);

  // Initialize player — only when videoId changes
  useEffect(() => {
    let mounted = true;

    async function init() {
      await loadYouTubeAPI();
      if (!mounted || !containerRef.current) return;

      playingRef.current = false;

      // the API swaps this element for an iframe, so it is made by hand: React only owns the wrapper
      const host = document.createElement("div");
      containerRef.current.replaceChildren(host);

      playerRef.current = new window.YT.Player(host, {
        videoId,
        playerVars: {
          autoplay: 1,
          modestbranding: 1,
          rel: 0,
          fs: 0,
          playsinline: 1,
          start: startRef.current > 3 ? Math.floor(startRef.current) : 0,
        },
        events: {
          onStateChange: (event: YT.OnStateChangeEvent) => {
            if (event.data === window.YT.PlayerState.ENDED) onEndedRef.current?.();
            if (event.data === window.YT.PlayerState.PLAYING) {
              playingRef.current = true;
              startTimeTracking();
            } else {
              playingRef.current = false;
              if (
                playerRef.current &&
                typeof playerRef.current.getCurrentTime === "function"
              ) {
                onTimeUpdateRef.current(playerRef.current.getCurrentTime(), false);
              }
              stopTracking();
            }
          },
          onReady: () => {
            if (playerRef.current && typeof playerRef.current.setPlaybackRate === "function") {
              playerRef.current.setPlaybackRate(rateRef.current);
            }
          },
        },
      });
    }

    init();

    return () => {
      mounted = false;
      stopTracking();
      try { playerRef.current?.destroy?.(); } catch { /* not ready yet */ }
      playerRef.current = null;
    };
    // Only re-init when videoId changes. Callbacks are stabilized via refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  // Handle playback rate changes
  useEffect(() => {
    if (
      playerRef.current &&
      typeof playerRef.current.setPlaybackRate === "function"
    ) {
      playerRef.current.setPlaybackRate(playbackRate);
    }
  }, [playbackRate]);

  return <div ref={containerRef} className="player" />;
}
