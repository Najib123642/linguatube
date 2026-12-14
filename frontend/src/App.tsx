import { useState, useCallback, useRef } from "react";
import "./App.css";
import { extractVideoId } from "./utils";
import { fetchTranscript, TranscriptError } from "./api";
import { parseTranscriptText } from "./subtitles";
import { useWhisper, type WhisperQuality } from "./useWhisper";
import { useLineTranslations } from "./useLineTranslations";
import SubtitleBar from "./components/SubtitleBar";
import type { TranscriptItem } from "./types";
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

function loadCachedTranscript(id: string): TranscriptItem[] | null {
  try {
    const raw = localStorage.getItem(`linguatube_tr_${id}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function saveCachedTranscript(id: string, items: TranscriptItem[]) {
  try {
    localStorage.setItem(`linguatube_tr_${id}`, JSON.stringify(items));
  } catch {
    /* storage full or unavailable: not critical */
  }
}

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

  const handleLoad = useCallback(async () => {
    const id = extractVideoId(url);
    if (!id) { setError(t.invalidUrl); return; }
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
  }, [url, t.invalidUrl, cancelWhisper, releaseLocal, resetPlayback, errorText]);

  const handleFilePick = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      loadToken.current++;
      cancelWhisper();
      releaseLocal();
      resetPlayback();

      const id = `local:${file.name}:${file.size}:${file.lastModified}`;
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
      <Header />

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
          onClick={() => fileInputRef.current?.click()}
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
          <button className="empty-state__btn" onClick={() => fileInputRef.current?.click()}>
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
