import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import "./App.css";
import { extractVideoId, findActiveSegment } from "./utils";
import { fetchTranscript, TranscriptError } from "./api";
import { parseTranscriptText, spreadLines } from "./subtitles";
import type { WhisperQuality } from "./whisper";
import { useJobs, stateForJob, enqueue, stopJob, removeJob, attachFile } from "./jobs";
import { useLineTranslations } from "./useLineTranslations";
import SubtitleBar from "./components/SubtitleBar";
import type { TranscriptItem } from "./types";
import { useBookmarks } from "./contexts/BookmarkContext";
import { saveVideo, loadVideo } from "./videoStore";
import {
  loadPartial, loadPosition, savePosition, loadSync, saveSync, loadSettings, saveSettings, SUB_SCALE,
  loadTargetLang, saveTargetLang, type Settings as AppSettings,
} from "./storage";
import type { PlayerHandle } from "./player";
import {
  type LibraryEntry, recoverEntries, loadLibrary, upsertEntry, deleteEverywhere, deleteSubtitles, removeLineTranslations, renameEntry, isLocalId, isDefaultTitle,
  youtubeThumb, fetchYouTubeTitle, makeThumbnail, loadCachedTranscript, saveCachedTranscript,
} from "./library";
import Library from "./components/Library";
import Settings from "./components/Settings";
import RecentList from "./components/RecentList";
import PlayerControls from "./components/PlayerControls";
import PartialBanner from "./components/PartialBanner";
import Queue, { JobsStrip } from "./components/Queue";
import { useI18n } from "./contexts/I18nContext";
import VideoPlayer from "./components/VideoPlayer";
import LocalPlayer from "./components/LocalPlayer";
import AudioTrackPicker from "./components/AudioTrackPicker";
import { useAudioTrack } from "./useAudioTrack";
import { prefetchDictionary } from "./dict";
import FullText from "./components/FullText";
import TranscriptHelper from "./components/TranscriptHelper";
import TranscriptPanel from "./components/TranscriptPanel";
import Header from "./components/Header";
import StatsBar from "./components/StatsBar";
import BookmarkPanel from "./components/BookmarkPanel";
import Quiz from "./components/Quiz";
import MobileNav from "./components/MobileNav";
import InstallPrompt from "./components/InstallPrompt";
import Onboarding from "./components/Onboarding";

// Speed constants
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
// Movies are read in small pieces, so the limit is about sanity, not memory.
const MAX_LOCAL_BYTES = 8 * 1024 * 1024 * 1024;
const MAX_PHONE_BYTES = 4 * 1024 * 1024 * 1024;
const isPhone = () => {
  try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; }
};

function App() {
  const { t } = useI18n();

  const [url, setUrl] = useState("");
  const [videoId, setVideoId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [startAt, setStartAt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const { bookmarks, removeByVideo } = useBookmarks();
  const [library, setLibrary] = useState<LibraryEntry[]>(() => recoverEntries(bookmarks.map((b) => b.videoId)));
  const [libraryOpen, setLibraryOpen] = useState(false);
  const attachIdRef = useRef<string | null>(null);
  const lastTimeRef = useRef(-1);
  const loadToken = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoIdRef = useRef<string | null>(null);
  videoIdRef.current = videoId;

  const [targetLang, setTargetLang] = useState(loadTargetLang);
  const handleTargetLang = useCallback((code: string) => {
    setTargetLang(code);
    saveTargetLang(code);
  }, []);
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loop, setLoop] = useState(false);
  const [isFull, setIsFull] = useState(false);
  const playerRef = useRef<PlayerHandle>(null);
  const containerRef = useRef<HTMLElement>(null);
  const transcriptRef = useRef<TranscriptItem[]>([]);
  const syncRef = useRef(0);
  const loopRef = useRef(false);
  const loopIdxRef = useRef(-1);
  const autoPauseRef = useRef(false);
  const apRef = useRef(-1);
  const apPrevRef = useRef(0);
  const playedRef = useRef(false);
  const curTimeRef = useRef(0);
  const lastPosSaveRef = useRef(0);
  const savingRef = useRef(new Set<string>());
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState("home");
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [syncOffset, setSyncOffset] = useState(0);
  const [showOnboarding, setShowOnboarding] = useState(
    () => !localStorage.getItem("linguatube_visited")
  );

  const [showLineTr, setShowLineTr] = useState(
    () => localStorage.getItem("linguatube_line_tr") !== "0",
  );
  const toggleLineTr = useCallback(() => {
    setShowLineTr((v) => {
      try { localStorage.setItem("linguatube_line_tr", v ? "0" : "1"); } catch { /* ignore */ }
      return !v;
    });
  }, []);

  // an unfinished movie keeps its marker, so "Continue" survives a reload
  useEffect(() => {
    setPartial(videoId ? loadPartial(videoId) : null);
  }, [videoId]);

  // sync offset is remembered per video
  useEffect(() => {
    setSyncOffset(videoId ? loadSync(videoId) : 0);
  }, [videoId]);

  const handleSyncOffsetChange = useCallback((delta: number) => {
    setSyncOffset((prev) => {
      const next = Math.round((prev + delta) * 10) / 10;
      const clamped = Math.max(-2, Math.min(2, next));
      if (videoIdRef.current) saveSync(videoIdRef.current, clamped);
      return clamped;
    });
  }, []);

  const handleSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--sub-scale", String(SUB_SCALE[settings.subSize]));
  }, [settings.subSize]);

  transcriptRef.current = transcript;
  syncRef.current = syncOffset;
  loopRef.current = loop;
  autoPauseRef.current = settings.autoPause;

  const cacheTranscript = useCallback(
    (id: string, items: TranscriptItem[]) => {
      if (!saveCachedTranscript(id, items)) setError(t.storageFull);
    },
    [t.storageFull],
  );

  const applyTranscript = useCallback(
    (items: TranscriptItem[]) => {
      setTranscript(items);
      setFetchError(null);
      if (videoIdRef.current) cacheTranscript(videoIdRef.current, items);
    },
    [cacheTranscript],
  );

  const [partial, setPartial] = useState<{ doneUntil: number; total: number } | null>(null);

  // Subtitle jobs run in the background (src/jobs.ts); this screen only mirrors the open video's job.
  const jobs = useJobs();
  const myJob = jobs.find((j) => j.id === videoId);
  const whisperState = useMemo(() => stateForJob(myJob, jobs), [myJob, jobs]);
  const [queueOpen, setQueueOpen] = useState(false);
  useEffect(() => { prefetchDictionary(); }, []);
  const audio = useAudioTrack(localUrl ? videoId : null, localFile);

  // Show new subtitles the moment a slice is finished.
  const jobSig = myJob ? `${myJob.status}:${myJob.doneUntil}` : "";
  useEffect(() => {
    if (!videoId) return;
    setPartial(loadPartial(videoId));
    if (!myJob || myJob.status === "queued" || myJob.status === "needs-file") return;
    const cached = loadCachedTranscript(videoId);
    if (cached && cached.length > 0) {
      setTranscript(cached);
      setFetchError(null);
    } else if (myJob.status === "error" && myJob.error === "empty") {
      setFetchError(t.genEmpty);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, jobSig]);

  // Other videos in the queue change the library list (line counts, thumbnails, saved files).
  const allSig = jobs.map((j) => `${j.id}:${j.status}:${j.doneUntil}`).join("|");
  useEffect(() => {
    setLibrary(loadLibrary());
  }, [allSig]);

  const flushPosition = useCallback(() => {
    const id = videoIdRef.current;
    if (id && playedRef.current) savePosition(id, curTimeRef.current);
  }, []);

  const exitFull = useCallback(() => {
    setIsFull(false);
    try {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      (screen.orientation as unknown as { unlock?: () => void })?.unlock?.();
    } catch { /* ignore */ }
  }, []);

  const resetPlayback = useCallback(() => {
    flushPosition();
    setCurrentTime(0);
    setIsPlaying(false);
    lastTimeRef.current = -1;
    curTimeRef.current = 0;
    playedRef.current = false;
    apRef.current = -1;
    loopIdxRef.current = -1;
    setLoop(false);
    exitFull();
  }, [flushPosition, exitFull]);

  const releaseLocal = useCallback(() => {
    setLocalUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    setLocalFile(null);
  }, []);

  const errorText = useCallback(
    (code: string) => {
      switch (code) {
        case "no_captions": return t.errNoCaptions;
        case "unavailable": return t.errUnavailable;
        case "network": return t.errNetwork;
        default: return t.errBlocked;
      }
    },
    [t],
  );

  const openYouTube = useCallback(
    async (id: string) => {
      const token = ++loadToken.current;
      releaseLocal();
      resetPlayback();
      setError(null);
      setFetchError(null);

      // The video always opens; the transcript loads separately.
      setVideoId(id);
      setStartAt(loadPosition(id));
      const cached = loadCachedTranscript(id);
      if (cached) { setTranscript(cached); setLoading(false); return; }

      setTranscript([]);
      setLoading(true);
      try {
        const data = await fetchTranscript(id);
        if (token === loadToken.current) {
          setTranscript(data);
          cacheTranscript(id, data);
        }
      } catch (err) {
        if (token === loadToken.current) {
          setFetchError(errorText(err instanceof TranscriptError ? err.code : "blocked"));
        }
      } finally {
        if (token === loadToken.current) setLoading(false);
      }
    },
    [releaseLocal, resetPlayback, errorText, cacheTranscript],
  );

  const handleLoad = useCallback(() => {
    const id = extractVideoId(url);
    if (!id) { setError(t.invalidUrl); return; }
    openYouTube(id);
  }, [url, t.invalidUrl, openYouTube]);

  const startLocal = useCallback(
    (file: File, id: string) => {
      loadToken.current++;
      releaseLocal();
      resetPlayback();
      setLocalUrl(URL.createObjectURL(file));
      setLocalFile(file);
      attachFile(id, file);
      setVideoId(id);
      setStartAt(loadPosition(id));
      setUrl("");
      setError(null);
      setFetchError(null);
      setLoading(false);
      setTranscript(loadCachedTranscript(id) ?? []);
    },
    [releaseLocal, resetPlayback],
  );

  const openPicker = useCallback(() => {
    attachIdRef.current = null;
    fileInputRef.current?.click();
  }, []);

  const handleFilePick = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      const attachId = attachIdRef.current;
      attachIdRef.current = null;
      if (!file) return;
      startLocal(file, attachId ?? `local:${file.name}:${file.size}:${file.lastModified}`);
    },
    [startLocal],
  );

  const closeVideo = useCallback(() => {
    loadToken.current++;
    releaseLocal();
    resetPlayback();
    setVideoId(null);
    setTranscript([]);
    setFetchError(null);
    setLoading(false);
    setUrl("");
    setMobileTab("home");
  }, [releaseLocal, resetPlayback]);

  /* Back to the home screen. An opened video adds one history entry, so the phone's Back button
     (and the Home button below) both lead home instead of leaving the app. */
  const hadVideo = useRef(false);
  useEffect(() => {
    if (videoId && !hadVideo.current) {
      try { history.pushState({ lt: 1 }, ""); } catch { /* ignore */ }
    }
    hadVideo.current = !!videoId;
  }, [videoId]);
  useEffect(() => {
    const onPop = () => { if (videoIdRef.current) closeVideo(); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [closeVideo]);
  const goHome = useCallback(() => {
    if (history.state?.lt) history.back(); // popstate closes the video
    else closeVideo();
    window.scrollTo?.({ top: 0 });
  }, [closeVideo]);

  const closeLibrary = useCallback(() => {
    setLibraryOpen(false);
    setMobileTab("home");
  }, []);

  const handleOpenEntry = useCallback(
    async (entry: LibraryEntry) => {
      if (entry.kind === "youtube") {
        closeLibrary();
        openYouTube(entry.id);
        return;
      }
      if (!entry.hasVideo) {
        // file picker must open inside the tap, so no await before it
        closeLibrary();
        attachIdRef.current = entry.id;
        fileInputRef.current?.click();
        return;
      }
      const file = await loadVideo(entry.id);
      closeLibrary();
      if (file) {
        startLocal(file, entry.id);
      } else {
        setLibrary(upsertEntry({ id: entry.id, kind: "local", hasVideo: false, sizeBytes: undefined }));
        setError(t.libFileMissing);
      }
    },
    [closeLibrary, openYouTube, startLocal, t.libFileMissing],
  );

  const handleDeleteEntry = useCallback(
    async (id: string) => {
      if (videoIdRef.current === id) closeVideo();
      removeJob(id);
      const list = await deleteEverywhere(id);
      removeByVideo(id);
      setLibrary(list);
    },
    [closeVideo, removeByVideo],
  );

  const handleDeleteAll = useCallback(async () => {
    closeVideo();
    for (const j of loadLibrary()) removeJob(j.id);
    let list = loadLibrary();
    for (const e of list) {
      list = await deleteEverywhere(e.id);
      removeByVideo(e.id);
    }
    setLibrary(list);
  }, [closeVideo, removeByVideo]);

  const handleRename = useCallback((id: string, title: string) => {
    setLibrary(renameEntry(id, title));
  }, []);

  const handleOpenById = useCallback(
    (id: string) => {
      const entry = loadLibrary().find((e) => e.id === id);
      if (entry) void handleOpenEntry(entry);
      else if (/^[a-zA-Z0-9_-]{11}$/.test(id)) openYouTube(id);
    },
    [handleOpenEntry, openYouTube],
  );

  // Fix a wrong word / remove a bad line. Line translations are dropped so they are redone from the new text.
  const handleEditLine = useCallback((index: number, text: string | null) => {
    const id = videoIdRef.current;
    if (!id) return;
    const items = transcriptRef.current.slice();
    if (!items[index]) return;
    if (text === null) items.splice(index, 1);
    else items[index] = { ...items[index], text };
    removeLineTranslations(id);
    applyTranscript(items);
  }, [applyTranscript]);

  // Re-spread all lines evenly between two times (for lyrics pasted without times).
  const handleRetime = useCallback((start: number, end: number) => {
    const items = transcriptRef.current;
    if (items.length === 0 || !(end > start)) return;
    const spread = spreadLines(items.map((x) => ({ text: x.text })), start, end);
    applyTranscript(spread);
  }, [applyTranscript]);

  // Make line `index` start at `time` (the playing position). With `shiftRest`, every later line moves by the same amount.
  const handleSetLineTime = useCallback((index: number, time: number, shiftRest: boolean) => {
    const items = transcriptRef.current.map((x) => ({ ...x }));
    if (!items[index]) return;
    const at = Math.max(0, Math.round(time * 10) / 10);
    const delta = at - items[index].start;
    items[index].start = at;
    if (shiftRest) for (let j = index + 1; j < items.length; j++) items[j].start = Math.max(0, Math.round((items[j].start + delta) * 10) / 10);
    const fit = (j: number) => {
      const next = items[j + 1];
      if (next && next.start > items[j].start) items[j].duration = Math.min(Math.max(next.start - items[j].start, 0.5), 12);
    };
    if (index > 0) fit(index - 1);
    fit(index);
    applyTranscript(items);
  }, [applyTranscript]);

  const [fullTextOpen, setFullTextOpen] = useState(false);

  const handleReplace = useCallback(() => {
    const id = videoIdRef.current;
    if (!id || !window.confirm(t.replaceConfirm)) return;
    removeJob(id);
    setLibrary(deleteSubtitles(id));
    setPartial(null);
    setTranscript([]);
    setFetchError(null);
    if (!isLocalId(id)) void openYouTube(id); // try the YouTube captions again
  }, [t.replaceConfirm, openYouTube]);

  // If the file dialog is dismissed, forget which library entry we wanted to attach to.
  useEffect(() => {
    const el = fileInputRef.current;
    const onCancel = () => { attachIdRef.current = null; };
    el?.addEventListener("cancel", onCancel);
    return () => el?.removeEventListener("cancel", onCancel);
  }, [showOnboarding]);

  // Remember every video you open (history), keep picked files on the device.
  useEffect(() => {
    if (!videoId) return;
    const local = isLocalId(videoId);
    const existing = loadLibrary().find((e) => e.id === videoId);
    const patch: Pick<LibraryEntry, "id" | "kind"> & Partial<LibraryEntry> = {
      id: videoId,
      kind: local ? "local" : "youtube",
      openedAt: Date.now(),
    };
    if (transcript.length > 0) patch.lines = transcript.length;
    else if (!existing) patch.lines = 0;
    if (!local && !existing?.thumb) patch.thumb = youtubeThumb(videoId);
    setLibrary(upsertEntry(patch));

    if (local && localFile) {
      if (!existing?.hasVideo && !savingRef.current.has(videoId)) {
        savingRef.current.add(videoId);
        saveVideo(videoId, localFile)
          .then((ok) =>
            setLibrary(upsertEntry({ id: videoId, kind: "local", hasVideo: ok, sizeBytes: ok ? localFile.size : undefined })),
          )
          .finally(() => savingRef.current.delete(videoId));
      }
      if (!existing?.thumb) {
        makeThumbnail(localFile).then((thumb) => {
          if (thumb) setLibrary(upsertEntry({ id: videoId, kind: "local", thumb }));
        });
      }
    }
    if (!local && (!existing || isDefaultTitle(existing))) {
      fetchYouTubeTitle(videoId).then((title) => {
        if (title) setLibrary(upsertEntry({ id: videoId, kind: "youtube", title }));
      });
    }
  }, [videoId, transcript, localFile]);

  // Save where you stopped when the app goes to the background.
  useEffect(() => {
    const onHide = () => flushPosition();
    const onVis = () => document.visibilityState === "hidden" && flushPosition();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [flushPosition]);

  // Fullscreen: leaving with Esc / the system back gesture.
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setIsFull(false); };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useEffect(() => {
    if (!isFull) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && exitFull();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isFull, exitFull]);

  const toggleFull = useCallback(() => {
    if (isFull) return exitFull();
    setIsFull(true);
    const el = containerRef.current as (HTMLElement & { webkitRequestFullscreen?: () => void }) | null;
    try {
      const p = el?.requestFullscreen?.();
      if (p) {
        void p.then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.("landscape")?.catch(() => {})).catch(() => {});
      } else el?.webkitRequestFullscreen?.();
    } catch { /* the CSS fullscreen below still works */ }
  }, [isFull, exitFull]);

  const handleGenerate = useCallback((quality: WhisperQuality) => {
    if (!localFile) return;
    const phone = isPhone();
    if (localFile.size > (phone ? MAX_PHONE_BYTES : MAX_LOCAL_BYTES)) {
      setFetchError(phone ? t.genTooBigPhone : t.genTooBig);
      return;
    }
    setFetchError(null);
    if (videoIdRef.current) enqueue(videoIdRef.current, localFile, { quality });
  }, [localFile, t.genTooBig, t.genTooBigPhone]);

  /** Pick up a stopped movie where it ended. */
  const handleContinueGenerate = useCallback(() => {
    if (!localFile || !videoIdRef.current) return;
    setFetchError(null);
    enqueue(videoIdRef.current, localFile);
  }, [localFile]);

  const handleStopGenerate = useCallback(() => {
    if (videoIdRef.current) stopJob(videoIdRef.current);
  }, []);

  const handleImportText = useCallback(
    (text: string) => {
      const items = parseTranscriptText(text, playerRef.current?.duration() ?? 0);
      if (items.length === 0) return false;
      applyTranscript(items);
      return true;
    },
    [applyTranscript],
  );

  const handleImportFile = useCallback(
    async (file: File) => {
      if (file.size > 5 * 1024 * 1024) return false;
      return handleImportText(await file.text());
    },
    [handleImportText],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => { if (e.key === "Enter") handleLoad(); },
    [handleLoad],
  );

  const handleSeek = useCallback((time: number) => {
    playerRef.current?.seek(time);
    apRef.current = -1;
    if (loopRef.current) {
      const i = findActiveSegment(transcriptRef.current, time + 0.01, syncRef.current);
      if (i >= 0) loopIdxRef.current = i;
    }
  }, []);

  const handleTimeUpdate = useCallback(
    (time: number, playing: boolean) => {
      curTimeRef.current = time;
      setIsPlaying(playing);
      const id = videoIdRef.current;

      if (playing) {
        playedRef.current = true;
        const tr = transcriptRef.current;
        const off = syncRef.current;
        if (tr.length > 0) {
          if (loopRef.current && loopIdxRef.current >= 0) {
            const seg = tr[loopIdxRef.current];
            if (seg && time >= seg.start + off + seg.duration - 0.05) {
              playerRef.current?.seek(seg.start + off);
              return;
            }
          }
          if (autoPauseRef.current) {
            // a big jump between two updates means the user seeked: re-arm on the new line
            if (Math.abs(time - apPrevRef.current) > 0.5) apRef.current = -1;
            apPrevRef.current = time;
            if (apRef.current < 0) {
              const i = findActiveSegment(tr, time, off);
              if (i >= 0) apRef.current = i;
            } else {
              const seg = tr[apRef.current];
              if (!seg) apRef.current = -1;
              else if (time >= seg.start + off + seg.duration - 0.03) {
                apRef.current = -1;
                playerRef.current?.pause();
              }
            }
          }
        }
        const now = Date.now();
        if (id && now - lastPosSaveRef.current > 3000) {
          lastPosSaveRef.current = now;
          savePosition(id, time);
        }
        if (Math.abs(time - lastTimeRef.current) < 0.05) return;
        lastTimeRef.current = time;
        setCurrentTime(time);
        return;
      }

      apRef.current = -1;
      apPrevRef.current = time;
      if (id && playedRef.current) savePosition(id, time);
      lastTimeRef.current = time;
      setCurrentTime(time);
    },
    [],
  );

  const handleEnded = useCallback(() => {
    const id = videoIdRef.current;
    if (id) savePosition(id, 0);
    playedRef.current = false;
  }, []);

  /** Line that contains `time`, or the last one that started before it. */
  const lineAt = useCallback((time: number) => {
    const tr = transcriptRef.current;
    const off = syncRef.current;
    let idx = -1;
    for (let i = 0; i < tr.length; i++) {
      if (tr[i].start + off <= time + 0.01) idx = i;
      else break;
    }
    return idx;
  }, []);

  const goToLine = useCallback(
    (i: number) => {
      const tr = transcriptRef.current;
      if (tr.length === 0) return;
      const n = Math.max(0, Math.min(tr.length - 1, i));
      handleSeek(tr[n].start + syncRef.current);
      playerRef.current?.play();
    },
    [handleSeek],
  );

  const prevLine = useCallback(() => {
    const i = lineAt(curTimeRef.current);
    if (i < 0) return goToLine(0);
    const sinceStart = curTimeRef.current - (transcriptRef.current[i].start + syncRef.current);
    goToLine(sinceStart > 1.5 ? i : i - 1);
  }, [lineAt, goToLine]);
  const nextLine = useCallback(() => goToLine(lineAt(curTimeRef.current) + 1), [lineAt, goToLine]);
  const repeatLine = useCallback(() => goToLine(Math.max(0, lineAt(curTimeRef.current))), [lineAt, goToLine]);

  const toggleLoop = useCallback(() => {
    setLoop((v) => {
      if (!v) loopIdxRef.current = Math.max(0, lineAt(curTimeRef.current));
      return !v;
    });
  }, [lineAt]);

  const toggleAutoPause = useCallback(() => {
    apRef.current = -1;
    handleSettings({ ...settings, autoPause: !settings.autoPause });
  }, [settings, handleSettings]);

  const handleMobileTabChange = useCallback((tab: string) => {
    setMobileTab(tab);
    if (tab === "home") { if (videoIdRef.current) goHome(); return; }
    if (tab === "library") setLibraryOpen(true);
    if (tab === "bookmarks") setBookmarksOpen(true);
    if (tab === "quiz") setQuizOpen(true);
  }, [goHome]);

  const libraryTitles = useMemo(
    () => Object.fromEntries(library.map((e) => [e.id, e.title])) as Record<string, string>,
    [library],
  );
  const fileBase = (videoId && libraryTitles[videoId]) || videoId || "subtitles";

  const lineTranslations = useLineTranslations(videoId, transcript, targetLang, showLineTr || fullTextOpen);

  const totalWords = transcript.reduce(
    (sum, item) => sum + item.text.split(/\s+/).filter(Boolean).length, 0
  );

  if (showOnboarding) {
    return <Onboarding onComplete={() => setShowOnboarding(false)} />;
  }

  return (
    <div className={`app${videoId ? " app--video" : ""}`}>
      <Header inVideo={!!videoId} onHome={goHome} onOpenLibrary={() => setLibraryOpen(true)} onOpenSettings={() => setSettingsOpen(true)} onOpenBookmarks={() => setBookmarksOpen(true)} onOpenQuiz={() => setQuizOpen(true)} />

      <div className="url-bar">
        <input
          className="url-bar__input"
          type="text"
          placeholder={t.pasteUrl}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={handleKeyDown}
          aria-label="YouTube video URL"
        />
        <button
          className="url-bar__icon-btn"
          onClick={openPicker}
          aria-label={t.pickVideo}
          title={t.pickVideo}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="M21 15l-5-5L5 21" />
          </svg>
        </button>
        <button
          className="url-bar__icon-btn"
          onClick={() => setQueueOpen(true)}
          aria-label={t.queueTitle}
          title={t.queueTitle}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M8 6h13M8 12h13M8 18h13" />
            <path d="M3 6h.01M3 12h.01M3 18h.01" />
          </svg>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,audio/*"
          hidden
          onChange={handleFilePick}
        />
        <button
          className={`url-bar__btn${loading ? " url-bar__btn--loading" : ""}`}
          onClick={handleLoad}
          disabled={loading || !url.trim()}
        >
          {loading ? t.loading : t.load}
        </button>
      </div>
      <JobsStrip onOpen={() => setQueueOpen(true)} />

      {error && (
        <div className="error-card" role="alert">
          <span className="error-card__icon" aria-hidden="true">{"\u26A0\uFE0F"}</span>
          <span className="error-card__text">{error}</span>
        </div>
      )}

      {!videoId && (
        <div className="empty-state">
          <div className="empty-state__icon" aria-hidden="true">&#9658;</div>
          <h1 className="empty-state__title">{t.appName}</h1>
          <p className="empty-state__subtitle">{t.emptyState} {t.emptyGallery}</p>
          <button className="empty-state__btn" onClick={openPicker}>
            {t.pickVideoBig}
          </button>
          <RecentList entries={library} onOpen={handleOpenEntry} onSeeAll={() => setLibraryOpen(true)} />
        </div>
      )}

      {videoId && (
        <>
          <StatsBar totalWords={totalWords} />

          <div className="controls-row">
            <span className="controls-row__label">{t.speed}</span>
            {SPEEDS.map((s) => (
              <button
                key={s}
                className={`controls-row__btn${playbackSpeed === s ? " controls-row__btn--active" : ""}`}
                onClick={() => setPlaybackSpeed(s)}
                aria-pressed={playbackSpeed === s}
              >
                {s}x
              </button>
            ))}
            <div className="controls-row__sync">
              <span className="controls-row__label">{t.syncLabel}</span>
              <button
                className="controls-row__sync-btn"
                onClick={() => handleSyncOffsetChange(-0.1)}
                aria-label={t.syncEarlier}
              >
                {"\u2212"}
              </button>
              <span className="controls-row__sync-value" dir="ltr">
                {syncOffset >= 0 ? "+" : ""}{syncOffset.toFixed(1)}s
              </span>
              <button
                className="controls-row__sync-btn"
                onClick={() => handleSyncOffsetChange(0.1)}
                aria-label={t.syncLater}
              >
                +
              </button>
            </div>
          </div>

          <div className="main-content">
            <section ref={containerRef} className={`video-container${isFull ? " video-container--full" : ""}`}>
              <div className="video-container__wrapper">
                {localUrl ? (
                  <LocalPlayer
                    ref={playerRef}
                    src={localUrl}
                    onTimeUpdate={handleTimeUpdate}
                    onEnded={handleEnded}
                    playbackRate={playbackSpeed}
                    startAt={startAt}
                    audioUrl={audio.audioUrl}
                    nativeTrack={audio.nativeTrack}
                  />
                ) : (
                  <VideoPlayer
                    ref={playerRef}
                    videoId={videoId}
                    onTimeUpdate={handleTimeUpdate}
                    onEnded={handleEnded}
                    playbackRate={playbackSpeed}
                    startAt={startAt}
                  />
                )}
              </div>
              {transcript.length > 0 && (
                <SubtitleBar
                  transcript={transcript}
                  currentTime={currentTime}
                  syncOffset={syncOffset}
                  translations={lineTranslations}
                  showTranslation={showLineTr}
                />
              )}
              {localUrl && (
                <AudioTrackPicker
                  tracks={audio.tracks}
                  current={audio.current}
                  onSelect={audio.select}
                  progress={audio.progress}
                  failed={audio.failed}
                  needsChoice={audio.needsChoice}
                  hasSubtitles={transcript.length > 0}
                />
              )}
              <PlayerControls
                hasSubtitles={transcript.length > 0}
                loop={loop}
                autoPause={settings.autoPause}
                isFull={isFull}
                onPrev={prevLine}
                onRepeat={repeatLine}
                onNext={nextLine}
                onToggleLoop={toggleLoop}
                onToggleAutoPause={toggleAutoPause}
                onToggleFull={toggleFull}
              />
            </section>

            {transcript.length > 0 && partial && localUrl && (
              <PartialBanner
                partial={partial}
                state={whisperState}
                onContinue={handleContinueGenerate}
                onStop={handleStopGenerate}
                onSeek={handleSeek}
              />
            )}

            {transcript.length > 0 ? (
              <TranscriptPanel
                transcript={transcript}
                currentTime={currentTime}
                isPlaying={isPlaying}
                onSeek={handleSeek}
                targetLang={targetLang}
                onTargetLangChange={handleTargetLang}
                videoId={videoId}
                totalWords={totalWords}
                syncOffset={syncOffset}
                lineTranslations={lineTranslations}
                showTranslation={showLineTr}
                onToggleTranslation={toggleLineTr}
                fileBase={fileBase}
                onReplace={handleReplace}
                onEditLine={handleEditLine}
                onRetime={handleRetime}
                onSetLineTime={handleSetLineTime}
                onOpenFullText={() => setFullTextOpen(true)}
              />
            ) : (
              <TranscriptHelper
                key={videoId}
                kind={localUrl ? "local" : "youtube"}
                loading={loading}
                fetchError={fetchError}
                whisper={whisperState}
                onGenerate={handleGenerate}
                needsTrackChoice={audio.needsChoice}
                onCancel={handleStopGenerate}
                onImportText={handleImportText}
                onImportFile={handleImportFile}
              />
            )}
          </div>
        </>
      )}

      <FullText
        isOpen={fullTextOpen}
        onClose={() => setFullTextOpen(false)}
        transcript={transcript}
        translations={lineTranslations}
        targetLang={targetLang}
        fileBase={fileBase}
      />

      <Queue isOpen={queueOpen} onClose={() => setQueueOpen(false)} onOpenVideo={handleOpenById} />

      <Library
        isOpen={libraryOpen}
        onClose={closeLibrary}
        entries={library}
        currentId={videoId}
        onOpen={handleOpenEntry}
        onDelete={handleDeleteEntry}
        onDeleteAll={handleDeleteAll}
        onRename={handleRename}
      />

      <Settings isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={handleSettings} />

      <BookmarkPanel
        isOpen={bookmarksOpen}
        onClose={() => { setBookmarksOpen(false); setMobileTab("home"); }}
        onSeek={handleSeek}
        videoId={videoId}
        titles={libraryTitles}
        onOpenVideo={handleOpenById}
      />

      <Quiz isOpen={quizOpen} onClose={() => { setQuizOpen(false); setMobileTab("home"); }} />

      <MobileNav
        activeTab={mobileTab}
        onTabChange={handleMobileTabChange}
      />

      <InstallPrompt />
    </div>
  );
}

export default App;
