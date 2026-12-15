import { useState, useCallback, useRef, useEffect } from "react";
import "./App.css";
import { extractVideoId } from "./utils";
import { fetchTranscript, TranscriptError } from "./api";
import { parseTranscriptText } from "./subtitles";
import { useWhisper, type WhisperQuality } from "./useWhisper";
import { useLineTranslations } from "./useLineTranslations";
import SubtitleBar from "./components/SubtitleBar";
import type { TranscriptItem } from "./types";
import { useBookmarks } from "./contexts/BookmarkContext";
import { saveVideo, loadVideo } from "./videoStore";
import {
  type LibraryEntry, recoverEntries, loadLibrary, upsertEntry, deleteEverywhere, isLocalId, isDefaultTitle,
  youtubeThumb, fetchYouTubeTitle, makeThumbnail, loadCachedTranscript, saveCachedTranscript,
} from "./library";
import Library from "./components/Library";
import { useI18n } from "./contexts/I18nContext";
import VideoPlayer from "./components/VideoPlayer";
import LocalPlayer from "./components/LocalPlayer";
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
const MAX_LOCAL_BYTES = 300 * 1024 * 1024;

function App() {
  const { t } = useI18n();

  const [url, setUrl] = useState("");
  const [videoId, setVideoId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [seekTo, setSeekTo] = useState<number | null>(null);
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

  const [targetLang, setTargetLang] = useState("fa");
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState("home");
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [syncOffset, setSyncOffset] = useState(() => {
    const saved = localStorage.getItem("linguatube_sync_offset");
    return saved ? parseFloat(saved) : 0;
  });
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

  const handleSyncOffsetChange = useCallback((delta: number) => {
    setSyncOffset((prev) => {
      const next = Math.round((prev + delta) * 10) / 10;
      const clamped = Math.max(-2, Math.min(2, next));
      localStorage.setItem("linguatube_sync_offset", String(clamped));
      return clamped;
    });
  }, []);

  const applyTranscript = useCallback((items: TranscriptItem[]) => {
    setTranscript(items);
    setFetchError(null);
    if (videoIdRef.current) saveCachedTranscript(videoIdRef.current, items);
  }, []);

  const whisper = useWhisper(
    useCallback(
      (items: TranscriptItem[]) => {
        if (items.length === 0) setFetchError(t.genEmpty);
        else applyTranscript(items);
      },
      [applyTranscript, t.genEmpty],
    ),
  );
  const { cancel: cancelWhisper, start: startWhisper } = whisper;

  const resetPlayback = useCallback(() => {
    setCurrentTime(0);
    setIsPlaying(false);
    setSeekTo(null);
    lastTimeRef.current = -1;
  }, []);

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
      cancelWhisper();
      releaseLocal();
      resetPlayback();
      setError(null);
      setFetchError(null);

      // The video always opens; the transcript loads separately.
      setVideoId(id);
      const cached = loadCachedTranscript(id);
      if (cached) { setTranscript(cached); setLoading(false); return; }

      setTranscript([]);
      setLoading(true);
      try {
        const data = await fetchTranscript(id);
        if (token === loadToken.current) setTranscript(data);
      } catch (err) {
        if (token === loadToken.current) {
          setFetchError(errorText(err instanceof TranscriptError ? err.code : "blocked"));
        }
      } finally {
        if (token === loadToken.current) setLoading(false);
      }
    },
    [cancelWhisper, releaseLocal, resetPlayback, errorText],
  );

  const handleLoad = useCallback(() => {
    const id = extractVideoId(url);
    if (!id) { setError(t.invalidUrl); return; }
    openYouTube(id);
  }, [url, t.invalidUrl, openYouTube]);

  const startLocal = useCallback(
    (file: File, id: string) => {
      loadToken.current++;
      cancelWhisper();
      releaseLocal();
      resetPlayback();
      setLocalUrl(URL.createObjectURL(file));
      setLocalFile(file);
      setVideoId(id);
      setUrl("");
      setError(null);
      setFetchError(null);
      setLoading(false);
      setTranscript(loadCachedTranscript(id) ?? []);
    },
    [cancelWhisper, releaseLocal, resetPlayback],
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
    cancelWhisper();
    releaseLocal();
    resetPlayback();
    setVideoId(null);
    setTranscript([]);
    setFetchError(null);
    setLoading(false);
    setUrl("");
  }, [cancelWhisper, releaseLocal, resetPlayback]);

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
      const list = await deleteEverywhere(id);
      removeByVideo(id);
      setLibrary(list);
    },
    [closeVideo, removeByVideo],
  );

  const handleDeleteAll = useCallback(async () => {
    closeVideo();
    let list = loadLibrary();
    for (const e of list) {
      list = await deleteEverywhere(e.id);
      removeByVideo(e.id);
    }
    setLibrary(list);
  }, [closeVideo, removeByVideo]);

  // If the file dialog is dismissed, forget which library entry we wanted to attach to.
  useEffect(() => {
    const el = fileInputRef.current;
    const onCancel = () => { attachIdRef.current = null; };
    el?.addEventListener("cancel", onCancel);
    return () => el?.removeEventListener("cancel", onCancel);
  }, [showOnboarding]);

  // Remember every video that has a transcript; keep the picked file on the device.
  useEffect(() => {
    if (!videoId || transcript.length === 0) return;
    const local = isLocalId(videoId);
    const existing = loadLibrary().find((e) => e.id === videoId);
    setLibrary(
      upsertEntry({
        id: videoId,
        kind: local ? "local" : "youtube",
        lines: transcript.length,
        openedAt: Date.now(),
        thumb: existing?.thumb ?? (local ? undefined : youtubeThumb(videoId)),
      }),
    );
    if (local && localFile) {
      if (!existing?.hasVideo) {
        saveVideo(videoId, localFile).then((ok) =>
          setLibrary(upsertEntry({ id: videoId, kind: "local", hasVideo: ok, sizeBytes: ok ? localFile.size : undefined })),
        );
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

  const handleGenerate = useCallback((quality: WhisperQuality) => {
    if (!localFile) return;
    if (localFile.size > MAX_LOCAL_BYTES) { setFetchError(t.genTooBig); return; }
    setFetchError(null);
    startWhisper(localFile, quality);
  }, [localFile, startWhisper, t.genTooBig]);

  const handleImportText = useCallback(
    (text: string) => {
      const items = parseTranscriptText(text);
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

  const handleSeek = useCallback((time: number) => { setSeekTo(time); }, []);

  const handleTimeUpdate = useCallback(
    (time: number, playing: boolean) => {
      setIsPlaying(playing);
      if (!playing) return;
      if (Math.abs(time - lastTimeRef.current) < 0.05) return;
      lastTimeRef.current = time;
      setCurrentTime(time);
    },
    [],
  );

  const handleMobileTabChange = useCallback((tab: string) => {
    setMobileTab(tab);
    if (tab === "library") setLibraryOpen(true);
    if (tab === "bookmarks") setBookmarksOpen(true);
    if (tab === "quiz") setQuizOpen(true);
  }, []);

  const lineTranslations = useLineTranslations(videoId, transcript, targetLang, showLineTr);

  const totalWords = transcript.reduce(
    (sum, item) => sum + item.text.split(/\s+/).filter(Boolean).length, 0
  );

  if (showOnboarding) {
    return <Onboarding onComplete={() => setShowOnboarding(false)} />;
  }

  return (
    <div className="app">
      <Header onOpenLibrary={() => setLibraryOpen(true)} />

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
              <span className="controls-row__sync-value">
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
            <section className="video-container">
              <div className="video-container__wrapper">
                {localUrl ? (
                  <LocalPlayer
                    src={localUrl}
                    onTimeUpdate={handleTimeUpdate}
                    seekTo={seekTo}
                    playbackRate={playbackSpeed}
                  />
                ) : (
                  <VideoPlayer
                    videoId={videoId}
                    onTimeUpdate={handleTimeUpdate}
                    seekTo={seekTo}
                    playbackRate={playbackSpeed}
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
            </section>

            {transcript.length > 0 ? (
              <TranscriptPanel
                transcript={transcript}
                currentTime={currentTime}
                isPlaying={isPlaying}
                onSeek={handleSeek}
                targetLang={targetLang}
                onTargetLangChange={setTargetLang}
                videoId={videoId}
                totalWords={totalWords}
                syncOffset={syncOffset}
                lineTranslations={lineTranslations}
                showTranslation={showLineTr}
                onToggleTranslation={toggleLineTr}
              />
            ) : (
              <TranscriptHelper
                key={videoId}
                kind={localUrl ? "local" : "youtube"}
                loading={loading}
                fetchError={fetchError}
                whisper={whisper.state}
                onGenerate={handleGenerate}
                onCancel={cancelWhisper}
                onImportText={handleImportText}
                onImportFile={handleImportFile}
              />
            )}
          </div>
        </>
      )}

      <Library
        isOpen={libraryOpen}
        onClose={closeLibrary}
        entries={library}
        currentId={videoId}
        onOpen={handleOpenEntry}
        onDelete={handleDeleteEntry}
        onDeleteAll={handleDeleteAll}
      />

      <BookmarkPanel
        isOpen={bookmarksOpen}
        onClose={() => { setBookmarksOpen(false); setMobileTab("home"); }}
        onSeek={handleSeek}
        videoId={videoId}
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
