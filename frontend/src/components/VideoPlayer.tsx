import { useEffect, useRef, useCallback } from "react";

interface Props {
  videoId: string;
  onTimeUpdate: (time: number, isPlaying: boolean) => void;
  seekTo: number | null;
  playbackRate?: number;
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

export default function VideoPlayer({ videoId, onTimeUpdate, seekTo, playbackRate = 1 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YT.Player | null>(null);
  const rafRef = useRef<number | undefined>(undefined);
  const playingRef = useRef(false);
  const onTimeUpdateRef = useRef(onTimeUpdate);

  // Keep the callback ref in sync without causing effect re-runs
  onTimeUpdateRef.current = onTimeUpdate;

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

      if (playerRef.current) {
        playerRef.current.destroy();
      }

      playingRef.current = false;

      playerRef.current = new window.YT.Player(containerRef.current, {
        videoId,
        playerVars: {
          autoplay: 1,
          modestbranding: 1,
          rel: 0,
        },
        events: {
          onStateChange: (event: YT.OnStateChangeEvent) => {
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
              playerRef.current.setPlaybackRate(playbackRate);
            }
          },
        },
      });
    }

    init();

    return () => {
      mounted = false;
      stopTracking();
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

  // Handle seek requests
  useEffect(() => {
    if (
      seekTo !== null &&
      playerRef.current &&
      typeof playerRef.current.seekTo === "function"
    ) {
      playerRef.current.seekTo(seekTo, true);
    }
  }, [seekTo]);

  return <div ref={containerRef} />;
}
