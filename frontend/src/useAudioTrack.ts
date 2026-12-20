import { useCallback, useEffect, useState } from "react";
import { defaultTrack, extractTrackToMp3, findEnglishTrack, probeAudioTracks, type AudioTrackInfo } from "./audio/ffmpegExtract";
import { loadTrack, saveTrack } from "./storage";
import { loadAudio, saveAudio } from "./videoStore";

const probeCache = new Map<string, AudioTrackInfo[]>();
const nativeSupported = () => typeof HTMLMediaElement !== "undefined" && "audioTracks" in HTMLMediaElement.prototype;

/**
 * Dubbed movies carry several audio languages and the browser plays the first one (often not English).
 * This finds the tracks and lets the learner pick one:
 *  - browsers that can switch tracks themselves (Safari) do it natively;
 *  - all others get that track extracted once to a small MP3 that plays in sync with the (muted) video.
 */
export function useAudioTrack(videoId: string | null, file: File | null) {
  const [tracks, setTracks] = useState<AudioTrackInfo[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  // find the tracks (headers only, quick); a moment after opening so playback starts first
  useEffect(() => {
    setTracks([]);
    setSelected(null);
    setAudioUrl(null);
    setProgress(null);
    setFailed(false);
    if (!videoId || !file) return;
    setSelected(loadTrack(videoId));
    const cached = probeCache.get(videoId);
    if (cached) {
      setTracks(cached);
      return;
    }
    let dead = false;
    const timer = window.setTimeout(() => {
      probeAudioTracks(file)
        .then((t) => {
          probeCache.set(videoId, t);
          if (!dead) setTracks(t);
        })
        .catch(() => {});
    }, 800);
    return () => {
      dead = true;
      window.clearTimeout(timer);
    };
  }, [videoId, file]);

  const def = tracks.length ? defaultTrack(tracks) : 0;
  const needsExtract = tracks.length > 1 && selected !== null && selected !== def && !nativeSupported();

  useEffect(() => {
    setFailed(false);
    if (!videoId || !file || !needsExtract || selected === null) {
      setAudioUrl(null);
      setProgress(null);
      return;
    }
    const ctl = new AbortController();
    let url: string | null = null;
    (async () => {
      try {
        let blob = await loadAudio(videoId, selected);
        if (!blob) {
          setProgress(0);
          blob = await extractTrackToMp3(file, selected, (r) => !ctl.signal.aborted && setProgress(r), ctl.signal);
          if (ctl.signal.aborted) return;
          void saveAudio(videoId, selected, blob);
        }
        if (ctl.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setAudioUrl(url);
        setProgress(null);
      } catch {
        if (!ctl.signal.aborted) {
          setFailed(true);
          setProgress(null);
        }
      }
    })();
    return () => {
      ctl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [videoId, file, selected, needsExtract]);

  const select = useCallback(
    (n: number) => {
      if (!videoId) return;
      saveTrack(videoId, n);
      setSelected(n);
    },
    [videoId],
  );

  return {
    tracks,
    /** What is playing now. */
    current: selected ?? def,
    select,
    audioUrl,
    /** For browsers that switch natively. */
    nativeTrack: tracks.length > 1 && selected !== null && nativeSupported() ? selected : null,
    progress,
    failed,
    /** Several languages and none is marked English: the learner has to say which one. */
    needsChoice: tracks.length > 1 && selected === null && findEnglishTrack(tracks) === null,
  };
}
