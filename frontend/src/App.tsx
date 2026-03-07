import { useState, useCallback, useRef } from "react";
import "./App.css";
import { extractVideoId } from "./utils";
import { fetchTranscript } from "./api";
import type { TranscriptItem } from "./types";
import { useI18n } from "./contexts/I18nContext";
import VideoPlayer from "./components/VideoPlayer";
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
  const lastTimeRef = useRef(-1);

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

  const handleSyncOffsetChange = useCallback((delta: number) => {
    setSyncOffset((prev) => {
      const next = Math.round((prev + delta) * 10) / 10;
      const clamped = Math.max(-2, Math.min(2, next));
      localStorage.setItem("linguatube_sync_offset", String(clamped));
      return clamped;
    });
  }, []);

  const handleLoad = useCallback(async () => {
    const id = extractVideoId(url);
    if (!id) { setError(t.invalidUrl); return; }
    setError(null); setLoading(true); setTranscript([]); setVideoId(null);
    try {
      const data = await fetchTranscript(id);
      setTranscript(data); setVideoId(id); setCurrentTime(0);
      setIsPlaying(false); setSeekTo(null); lastTimeRef.current = -1;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load transcript");
    } finally { setLoading(false); }
  }, [url, t.invalidUrl]);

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

      {!videoId && !loading && (
        <div className="empty-state">
          <div className="empty-state__icon" aria-hidden="true">&#9658;</div>
          <h1 className="empty-state__title">{t.appName}</h1>
          <p className="empty-state__subtitle">{t.emptyState}</p>
        </div>
      )}

      {loading && (
        <div className="skeleton-container" role="status" aria-label={t.loadingTranscript}>
          <div className="skeleton-line skeleton-line--wide" />
          <div className="skeleton-line skeleton-line--medium" />
          <div className="skeleton-line skeleton-line--narrow" />
          <div className="skeleton-line skeleton-line--wide" />
          <div className="skeleton-line skeleton-line--medium" />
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
                <VideoPlayer
                  videoId={videoId}
                  onTimeUpdate={handleTimeUpdate}
                  seekTo={seekTo}
                  playbackRate={playbackSpeed}
                />
              </div>
            </section>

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
            />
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
