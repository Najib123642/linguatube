import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import "./App.css";
import { cleanWord, extractVideoId, findActiveWord, formatTime, splitWords } from "./utils";
import { detects, mainLang, toneOrder } from "./languages";
import { fetchTranscript, translateWord, TranscriptError } from "./api";
import { parseTranscriptText, spreadLines } from "./subtitles";
import { toSrt, safeFileName } from "./srt";
import { useJobs, enqueue, stopJob, removeJob, retryJob, attachFile, getFile, refreshWakeLock, keepFileForLater } from "./jobs";
import { useLineTranslations } from "./useLineTranslations";
import type { TranscriptItem } from "./types";
import { useBookmarks } from "./contexts/BookmarkContext";
import { useI18n } from "./contexts/I18nContext";
import { canPickHandles, loadVideo, openStored, pickWithHandles, saveHandle, type Picked } from "./videoStore";
import {
  loadPartial, loadPosition, savePosition, loadSync, saveSync, loadSettings, saveSettings, SUB_SCALE,
  loadTargetLang, saveTargetLang, loadSubLang, loadSubTrack, saveSubChoice, clearPartial, downloadText, type Settings, type Partial as PartialRun,
} from "./storage";
import type { PlayerHandle } from "./player";
import {
  type LibraryEntry, recoverEntries, loadLibrary, upsertEntry, deleteEverywhere, deleteSubtitles, removeLineTranslations, renameEntry, isLocalId,
  isDefaultTitle, localNameFromId, sortedLibrary, youtubeThumb, fetchYouTubeTitle, loadCachedTranscript, saveCachedTranscript,
} from "./library";
import { useAudioTrack } from "./useAudioTrack";
import { prefetchDictionary } from "./dict";
import { refreshDownloads } from "./downloads";
import { MODELS, MULTI_MODELS, type MultiQuality, type Quality } from "./models";
import { Item, Sheet, fill, useNum, useToast } from "./ui/kit";
import Icon, { type IconName } from "./ui/Icon";
import VideoPlayer from "./components/VideoPlayer";
import LocalPlayer from "./components/LocalPlayer";
import PlayScreen from "./components/PlayScreen";
import Feed, { Listening, type WordTap } from "./components/Feed";
import Dictation from "./components/Dictation";
import WordSheet from "./components/WordSheet";
import LibraryScreen from "./components/LibraryScreen";
import QueueScreen from "./components/QueueScreen";
import PracticeScreen from "./components/PracticeScreen";
import SettingsScreen from "./components/SettingsScreen";
import { AddSheet, AudioSheet, ImportSheet, LangSheet, LineSheet, LinkSheet, SyncSheet, TextSheet } from "./components/Sheets";
import { errorText as jobError, runningText, barPercent } from "./components/jobText";
import { CompareSheet, MakeSheet, RelineSheet, type MakeChoice } from "./components/MakeSheet";
import { changedLines, dropPrevious, loadPrevious, savePrevious } from "./redo";
import InstallPrompt from "./components/InstallPrompt";
import { UpdateBanner, UpdatePrompt } from "./components/AppUpdate";
import { startUpdates } from "./updates";
import Onboarding from "./components/Onboarding";

// Movies are read in small pieces, so the limit is about sanity, not memory.
const MAX_LOCAL_BYTES = 8 * 1024 * 1024 * 1024;
const MAX_PHONE_BYTES = 4 * 1024 * 1024 * 1024;
const isPhone = () => {
  try { return window.matchMedia("(pointer: coarse)").matches; } catch { return false; }
};
const localId = (file: File) => `local:${file.name}:${file.size}:${file.lastModified}`;

type Screen = "play" | "lib" | "queue" | "prac" | "set";
type SheetState =
  | { type: "add" | "link" | "more" | "audio" | "lang" | "sync" | "import" | "text" }
  | { type: "make"; id: string; file: File; again?: boolean }
  | { type: "reline"; index: number }
  | { type: "compare" }
  | { type: "bulk"; files: File[] }
  | { type: "line"; index: number };

const NAV: [Screen, IconName][] = [["play", "circle-play"], ["lib", "library"], ["prac", "book-open"], ["set", "settings"]];
type Orientation = { lock?: (o: string) => Promise<void>; unlock?: () => void };
const orientation = () => screen.orientation as unknown as Orientation | undefined;

function App() {
  const { t } = useI18n();
  const num = useNum();
  const [toast, say] = useToast();

  const [screenName, setScreen] = useState<Screen>("play");
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [wordTap, setWordTap] = useState<WordTap | null>(null);
  const [fixing, setFixing] = useState(false); // the word box opens ready for typing
  const [query, setQuery] = useState<string | null>(null);
  const [linkError, setLinkError] = useState("");
  const [homeUrl, setHomeUrl] = useState("");

  const [videoId, setVideoId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptItem[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [startAt, setStartAt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [ratio, setRatio] = useState(16 / 9);
  const [full, setFull] = useState(false);
  const [writing, setWriting] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);
  const [syncOffset, setSyncOffset] = useState(0);
  const [partial, setPartial] = useState<PartialRun | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(() => !localStorage.getItem("linguatube_visited"));

  const { bookmarks, addBookmark, isBookmarked, removeByVideo } = useBookmarks();
  const [library, setLibrary] = useState<LibraryEntry[]>(() => recoverEntries(bookmarks.map((b) => b.videoId)));

  const [targetLang, setTargetLang] = useState(loadTargetLang);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const patchSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((old) => {
      const next = { ...old, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);
  const [showTr, setShowTr] = useState(() => localStorage.getItem("linguatube_line_tr") !== "0");
  const changeShowTr = useCallback((v: boolean) => {
    setShowTr(v);
    try { localStorage.setItem("linguatube_line_tr", v ? "1" : "0"); } catch { /* ignore */ }
  }, []);

  const playerRef = useRef<PlayerHandle>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const manyRef = useRef<HTMLInputElement>(null);
  const attachRef = useRef<{ id: string; open: boolean } | null>(null);
  const loadToken = useRef(0);
  const videoIdRef = useRef<string | null>(null);
  videoIdRef.current = videoId;
  const transcriptRef = useRef<TranscriptItem[]>([]);
  transcriptRef.current = transcript;
  const syncRef = useRef(0);
  syncRef.current = syncOffset;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const writingRef = useRef(false);
  writingRef.current = writing !== null;
  const playingRef = useRef(false);
  const playedRef = useRef(false);
  const curTimeRef = useRef(0);
  const lastTimeRef = useRef(-1);
  const lastPosSaveRef = useRef(0);
  const loopIdxRef = useRef(-1);
  const apRef = useRef(-1);
  const apPrevRef = useRef(0);
  const segmentRef = useRef<{ start: number; end: number; armed: boolean } | null>(null);
  const resumeRef = useRef(false);

  useEffect(() => { prefetchDictionary(); void refreshDownloads(); }, []);
  useEffect(() => { startUpdates(); }, []);
  useEffect(() => {
    document.documentElement.style.setProperty("--sub-scale", String(SUB_SCALE[settings.subSize]));
  }, [settings.subSize]);
  useEffect(() => { refreshWakeLock(); }, [settings.awake]);
  useEffect(() => {
    setSyncOffset(videoId ? loadSync(videoId) : 0);
    setPartial(videoId ? loadPartial(videoId) : null);
  }, [videoId]);

  const audio = useAudioTrack(localUrl ? videoId : null, localFile);

  /* ── subtitle jobs run in the background (src/jobs.ts); this screen mirrors the open video's ── */

  const jobs = useJobs();
  const myJob = jobs.find((j) => j.id === videoId);
  const jobSig = myJob ? `${myJob.status}:${myJob.doneUntil}` : "";
  useEffect(() => {
    if (!videoId) return;
    setPartial(loadPartial(videoId));
    if (!myJob || myJob.status === "queued" || myJob.status === "needs-file") return;
    const cached = loadCachedTranscript(videoId);
    if (cached && cached.length > 0) {
      setTranscript(cached);
      setFetchError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, jobSig]);

  const allSig = jobs.map((j) => `${j.id}:${j.status}:${j.doneUntil}`).join("|");
  useEffect(() => {
    setLibrary(loadLibrary());
    void refreshDownloads();
  }, [allSig]);

  /* ── opening videos ── */

  const flushPosition = useCallback(() => {
    const id = videoIdRef.current;
    if (id && playedRef.current) savePosition(id, curTimeRef.current);
  }, []);

  const exitFull = useCallback(() => {
    setFull(false);
    try {
      orientation()?.unlock?.();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    } catch { /* ignore */ }
  }, []);

  const resetPlayback = useCallback((at: number) => {
    flushPosition();
    setStartAt(at);
    setCurrentTime(at);
    setDuration(0);
    setIsPlaying(false);
    setRatio(16 / 9);
    setWriting(null);
    setWordTap(null);
    setQuery(null);
    setSheet(null);
    setDrawer(false);
    setScreen("play");
    exitFull();
    curTimeRef.current = at;
    lastTimeRef.current = -1;
    playingRef.current = false;
    playedRef.current = false;
    apRef.current = -1;
    loopIdxRef.current = -1;
    segmentRef.current = null;
  }, [flushPosition, exitFull]);

  const releaseLocal = useCallback(() => {
    setLocalUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    setLocalFile(null);
  }, []);

  const storeTranscript = useCallback((id: string, items: TranscriptItem[]) => {
    if (!saveCachedTranscript(id, items)) say(t.storageFull);
  }, [say, t.storageFull]);

  const applyTranscript = useCallback((items: TranscriptItem[]) => {
    setTranscript(items);
    setFetchError(null);
    if (videoIdRef.current) storeTranscript(videoIdRef.current, items);
  }, [storeTranscript]);

  const captionError = useCallback((code: string) => {
    switch (code) {
      case "no_captions": return t.errNoCaptions;
      case "unavailable": return t.errUnavailable;
      case "network": return t.errNetwork;
      default: return t.errBlocked;
    }
  }, [t]);

  const openYouTube = useCallback(async (id: string) => {
    const token = ++loadToken.current;
    releaseLocal();
    resetPlayback(loadPosition(id));
    setFetchError(null);
    // the video always opens; the text loads separately
    setVideoId(id);
    const cached = loadCachedTranscript(id);
    if (cached) { setTranscript(cached); setLoading(false); return; }
    setTranscript([]);
    setLoading(true);
    try {
      const data = await fetchTranscript(id);
      if (token === loadToken.current) {
        setTranscript(data);
        storeTranscript(id, data);
      }
    } catch (err) {
      if (token === loadToken.current) setFetchError(captionError(err instanceof TranscriptError ? err.code : "blocked"));
    } finally {
      if (token === loadToken.current) setLoading(false);
    }
  }, [releaseLocal, resetPlayback, captionError, storeTranscript]);

  const openLink = useCallback((url: string) => {
    const id = extractVideoId(url);
    if (!id) return setLinkError(t.invalidUrl);
    setLinkError("");
    setHomeUrl("");
    void openYouTube(id);
  }, [openYouTube, t.invalidUrl]);

  const startLocal = useCallback((file: File, id: string) => {
    loadToken.current++;
    releaseLocal();
    resetPlayback(loadPosition(id));
    setLocalUrl(URL.createObjectURL(file));
    setLocalFile(file);
    attachFile(id, file);
    setVideoId(id);
    setFetchError(null);
    setLoading(false);
    setTranscript(loadCachedTranscript(id) ?? []);
  }, [releaseLocal, resetPlayback]);

  const closeVideo = useCallback(() => {
    loadToken.current++;
    releaseLocal();
    resetPlayback(0);
    setVideoId(null);
    setTranscript([]);
    setFetchError(null);
    setLoading(false);
  }, [releaseLocal, resetPlayback]);

  const tooBig = useCallback((file: File) => file.size > (isPhone() ? MAX_PHONE_BYTES : MAX_LOCAL_BYTES), []);

  const addMany = useCallback((files: File[], lang?: string, opts: { model?: string; short?: boolean } = {}) => {
    let added = 0;
    let had = 0;
    let big = 0;
    for (const file of files) {
      const id = localId(file);
      if (tooBig(file)) { big++; continue; }
      if ((loadCachedTranscript(id) ?? []).length > 0 && !loadPartial(id)) { had++; continue; }
      if (lang) saveSubChoice(id, lang);
      enqueue(id, file, { title: localNameFromId(id), ...opts });
      added++;
    }
    setLibrary(loadLibrary());
    setSheet(null);
    setScreen("queue");
    say([added && `${t.queueAdded}: ${num(added)}`, had && `${t.queueHad}: ${num(had)}`, big && `${t.queueTooBig}: ${num(big)}`].filter(Boolean).join(" · "));
  }, [tooBig, say, t, num]);

  /* Where the phone allows it, the picker also gives a pointer to the file, so it can be opened again later. */
  const link = useCallback(async (id: string, handle: unknown) => {
    if (await saveHandle(id, handle)) setLibrary(upsertEntry({ id, kind: "local", linked: true }));
  }, []);

  const gotOne = useCallback(async (file: File, handle?: unknown) => {
    const attach = attachRef.current;
    attachRef.current = null;
    const id = attach?.id ?? localId(file);
    if (handle) await link(id, handle); // before anything decides whether to copy the file
    if (attach && !attach.open) return attachFile(attach.id, file);
    startLocal(file, id);
  }, [link, startLocal]);

  const gotMany = useCallback(async (picked: Picked[] | File[]) => {
    const files: File[] = [];
    for (const p of picked) {
      if (p instanceof File) files.push(p);
      else {
        files.push(p.file);
        if (!tooBig(p.file)) await link(localId(p.file), p.handle);
      }
    }
    setSheet({ type: "bulk", files });
  }, [link, tooBig]);

  /* the file dialogs must open inside the tap itself: no await before them */
  const pickOne = useCallback((attach: { id: string; open: boolean } | null = null) => {
    attachRef.current = attach;
    setSheet(null);
    setDrawer(false);
    if (!canPickHandles()) return void fileRef.current?.click();
    void pickWithHandles(false).then((got) => {
      if (got === null) fileRef.current?.click();
      else if (got[0]) void gotOne(got[0].file, got[0].handle);
    });
  }, [gotOne]);
  const pickMany = useCallback(() => {
    setSheet(null);
    if (!canPickHandles()) return void manyRef.current?.click();
    void pickWithHandles(true).then((got) => {
      if (got === null) manyRef.current?.click();
      else if (got.length) void gotMany(got);
    });
  }, [gotMany]);

  const onPicked = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void gotOne(file);
    else attachRef.current = null;
  }, [gotOne]);

  const onPickedMany = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (files.length) void gotMany(files);
  }, [gotMany]);

  const openEntry = useCallback(async (entry: LibraryEntry) => {
    setDrawer(false);
    if (entry.id === videoIdRef.current) return setScreen("play");
    if (entry.kind === "youtube") return void openYouTube(entry.id);
    const kept = getFile(entry.id);
    if (kept) return startLocal(kept, entry.id);
    if (!entry.hasVideo && !entry.linked) return pickOne({ id: entry.id, open: true });
    const got = await openStored(entry.id, true);
    if (got.file) return startLocal(got.file, entry.id);
    if (got.why === "denied") return say(t.libAllow);
    setLibrary(upsertEntry({ id: entry.id, kind: "local", hasVideo: false, linked: false }));
    say(t.libFileMissing);
  }, [openYouTube, startLocal, pickOne, say, t.libFileMissing, t.libAllow]);

  const openById = useCallback((id: string) => {
    const entry = loadLibrary().find((e) => e.id === id);
    if (entry) void openEntry(entry);
    else if (/^[a-zA-Z0-9_-]{11}$/.test(id)) void openYouTube(id);
  }, [openEntry, openYouTube]);

  /* ── making subtitles ── */

  const startMaking = useCallback((id: string, file: File, opts: { model?: string; short?: boolean } = {}) => {
    if (tooBig(file)) return say(isPhone() ? t.genTooBigPhone : t.genTooBig);
    setFetchError(null);
    enqueue(id, file, opts);
    if (id !== videoIdRef.current) say(t.queueAdded);
  }, [tooBig, say, t]);

  /** Always ask first: which language, which model, what to translate to. */
  const askMake = useCallback((id: string, file: File) => setSheet({ type: "make", id, file }), []);

  const chooseFor = useCallback(async (id: string) => {
    const file = getFile(id) ?? (await loadVideo(id, true));
    if (file) setSheet({ type: "make", id, file });
    else pickOne({ id, open: false });
  }, [pickOne]);

  const makeEntry = useCallback(async (entry: LibraryEntry) => {
    const file = getFile(entry.id) ?? (entry.hasVideo || entry.linked ? await loadVideo(entry.id, true) : null);
    if (file) askMake(entry.id, file);
    else pickOne({ id: entry.id, open: true });
  }, [askMake, pickOne]);

  /* ── library actions ── */

  const deleteEntry = useCallback(async (id: string) => {
    if (videoIdRef.current === id) {
      closeVideo();
      setScreen("lib");
    }
    removeJob(id);
    const list = await deleteEverywhere(id);
    removeByVideo(id);
    setLibrary(list);
  }, [closeVideo, removeByVideo]);

  const deleteAll = useCallback(async () => {
    closeVideo();
    setScreen("lib");
    let list = loadLibrary();
    for (const e of list) {
      removeJob(e.id);
      list = await deleteEverywhere(e.id);
      removeByVideo(e.id);
    }
    setLibrary(list);
  }, [closeVideo, removeByVideo]);

  const removeSubs = useCallback((id: string) => {
    removeJob(id);
    setLibrary(deleteSubtitles(id));
    if (videoIdRef.current === id) {
      setTranscript([]);
      setPartial(null);
      setFetchError(null);
    }
  }, []);

  const replaceSubs = useCallback(() => {
    const id = videoIdRef.current;
    if (!id) return;
    // a video on the device: nothing is removed until the choices are confirmed
    if (isLocalId(id) && localFile) return setSheet({ type: "make", id, file: localFile, again: true });
    if (!window.confirm(t.replaceConfirm)) return;
    setSheet(null);
    removeSubs(id);
    if (!isLocalId(id)) void openYouTube(id); // try the YouTube captions again
  }, [t.replaceConfirm, removeSubs, openYouTube, localFile]);

  /* ── what the person chose in the sheet ── */

  const applyChoice = useCallback((c: MakeChoice) => {
    const s = settingsRef.current;
    const patch: Partial<Settings> = { awake: c.awake };
    const quality = (Object.keys(MODELS) as Quality[]).find((q) => MODELS[q] === c.model);
    const multi = (Object.keys(MULTI_MODELS) as MultiQuality[]).find((q) => MULTI_MODELS[q] === c.model);
    if (quality) patch.quality = quality;
    else if (multi && c.lang !== "en") patch.multi = multi;
    if (!s.heard.includes(c.lang)) patch.heard = [...s.heard, c.lang];
    patchSettings(patch);
    if (c.translate) {
      setTargetLang(c.translate);
      saveTargetLang(c.translate);
    }
    changeShowTr(!!c.translate);
  }, [patchSettings, changeShowTr]);

  const restorePrevious = useCallback(() => {
    const id = videoIdRef.current;
    const old = id ? loadPrevious(id) : null;
    if (!id || !old) return;
    removeJob(id);
    clearPartial(id);
    setPartial(null);
    removeLineTranslations(id);
    applyTranscript(old);
    dropPrevious(id);
    setSheet(null);
  }, [applyTranscript]);

  const keepNew = useCallback(() => {
    if (videoIdRef.current) dropPrevious(videoIdRef.current);
    setSheet(null);
  }, []);

  /* ── editing the text ── */

  // Line translations are dropped so they are redone from the new text.
  const editLine = useCallback((index: number, text: string | null) => {
    const id = videoIdRef.current;
    const items = transcriptRef.current.slice();
    if (!id || !items[index]) return;
    if (text === null) items.splice(index, 1);
    else items[index] = { ...items[index], text };
    removeLineTranslations(id);
    applyTranscript(items);
  }, [applyTranscript]);

  // corrected from the word box: the box stays on the word at that place in the new text
  const correctLine = useCallback((index: number, text: string) => {
    editLine(index, text);
    setWordTap((tap) => {
      if (!tap || tap.line !== index) return tap;
      const words = splitWords(text);
      const at = Math.max(0, Math.min(tap.index, words.length - 1));
      return { word: cleanWord(words[at] ?? "") || tap.word, line: index, index: at };
    });
  }, [editLine]);

  // Make line `index` start at the playing position; with `shiftRest` every later line moves too.
  const setLineTime = useCallback((index: number, shiftRest: boolean) => {
    const items = transcriptRef.current.map((x) => ({ ...x }));
    if (!items[index]) return;
    const at = Math.max(0, Math.round((curTimeRef.current - syncRef.current) * 10) / 10);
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

  const retime = useCallback((start: number, end: number) => {
    const items = transcriptRef.current;
    if (items.length && end > start) applyTranscript(spreadLines(items.map((x) => ({ text: x.text })), start, end));
  }, [applyTranscript]);

  const changeSync = useCallback((delta: number) => {
    setSyncOffset((prev) => {
      const next = Math.max(-2, Math.min(2, Math.round((prev + delta) * 10) / 10));
      if (videoIdRef.current) saveSync(videoIdRef.current, next);
      return next;
    });
  }, []);

  const importText = useCallback((text: string) => {
    const items = parseTranscriptText(text, playerRef.current?.duration() ?? 0);
    if (!items.length) return false;
    applyTranscript(items);
    return true;
  }, [applyTranscript]);
  const importFile = useCallback(
    async (file: File) => file.size <= 5 * 1024 * 1024 && importText(await file.text()),
    [importText],
  );

  /* ── remember every video you open, keep picked files on the device ── */

  useEffect(() => {
    if (!videoId) return;
    const local = isLocalId(videoId);
    const existing = loadLibrary().find((e) => e.id === videoId);
    const patch: Pick<LibraryEntry, "id" | "kind"> & Partial<LibraryEntry> = { id: videoId, kind: local ? "local" : "youtube", openedAt: Date.now() };
    if (transcript.length > 0) patch.lines = transcript.length;
    else if (!existing) patch.lines = 0;
    if (!local && !existing?.thumb) patch.thumb = youtubeThumb(videoId);
    setLibrary(upsertEntry(patch));

    if (local && localFile) void keepFileForLater(videoId, localFile).then(() => setLibrary(loadLibrary()));
    if (!local && (!existing || isDefaultTitle(existing))) {
      void fetchYouTubeTitle(videoId).then((title) => {
        if (title) setLibrary(upsertEntry({ id: videoId, kind: "youtube", title }));
      });
    }
  }, [videoId, transcript, localFile]);

  useEffect(() => {
    const onVis = () => document.visibilityState === "hidden" && flushPosition();
    window.addEventListener("pagehide", flushPosition);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pagehide", flushPosition);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [flushPosition]);

  // the players learn the length late, and time updates stop while paused
  useEffect(() => {
    if (!videoId) return;
    const timer = window.setInterval(() => {
      const d = playerRef.current?.duration() ?? 0;
      if (d > 0) setDuration((old) => (Math.abs(old - d) > 0.5 ? d : old));
    }, 500);
    return () => window.clearInterval(timer);
  }, [videoId]);

  /* ── playback ── */

  /** Line that contains `time`, or the last one that started before it. */
  const lineAt = useCallback((time: number) => {
    const tr = transcriptRef.current;
    let idx = -1;
    for (let i = 0; i < tr.length; i++) {
      if (tr[i].start + syncRef.current <= time + 0.01) idx = i;
      else break;
    }
    return idx;
  }, []);

  const seek = useCallback((time: number) => {
    playerRef.current?.seek(time);
    curTimeRef.current = time;
    setCurrentTime(time);
    apRef.current = -1;
    if (settingsRef.current.repeat) loopIdxRef.current = lineAt(time);
  }, [lineAt]);

  const goToLine = useCallback((i: number) => {
    const tr = transcriptRef.current;
    if (!tr.length) return;
    seek(tr[Math.max(0, Math.min(tr.length - 1, i))].start + syncRef.current);
    playerRef.current?.play();
  }, [seek]);

  const prev = useCallback(() => {
    const tr = transcriptRef.current;
    if (!tr.length) return seek(Math.max(0, curTimeRef.current - 10));
    const i = lineAt(curTimeRef.current);
    if (i < 0) return goToLine(0);
    goToLine(curTimeRef.current - (tr[i].start + syncRef.current) > 1.5 ? i : i - 1);
  }, [lineAt, goToLine, seek]);

  const next = useCallback(() => {
    if (!transcriptRef.current.length) return seek(curTimeRef.current + 10);
    goToLine(lineAt(curTimeRef.current) + 1);
  }, [lineAt, goToLine, seek]);

  const playPause = useCallback(() => {
    segmentRef.current = null;
    if (playingRef.current) playerRef.current?.pause();
    else playerRef.current?.play();
  }, []);

  useEffect(() => {
    loopIdxRef.current = settings.repeat ? lineAt(curTimeRef.current) : -1;
  }, [settings.repeat, lineAt]);

  const onTime = useCallback((time: number, playing: boolean) => {
    curTimeRef.current = time;
    playingRef.current = playing;
    setIsPlaying(playing);
    const id = videoIdRef.current;
    if (!playing) {
      apRef.current = -1;
      apPrevRef.current = time;
      if (id && playedRef.current) savePosition(id, time);
      lastTimeRef.current = time;
      setCurrentTime(time);
      return;
    }
    playedRef.current = true;
    const tr = transcriptRef.current;
    const off = syncRef.current;
    const segment = segmentRef.current;
    if (segment) {
      // writing practice: stop at the end of the sentence (armed only once we are inside it)
      if (time < segment.end - 0.1 && time >= segment.start - 1) segment.armed = true;
      else if (segment.armed && time >= segment.end - 0.03) {
        segmentRef.current = null;
        playerRef.current?.pause();
      }
    } else if (tr.length && !writingRef.current) {
      if (settingsRef.current.repeat && loopIdxRef.current >= 0) {
        const seg = tr[loopIdxRef.current];
        if (seg && time >= seg.start + off + seg.duration - 0.05) {
          playerRef.current?.seek(seg.start + off);
          return;
        }
      }
      if (settingsRef.current.repeat && loopIdxRef.current < 0) loopIdxRef.current = lineAt(time);
      if (settingsRef.current.autoPause) {
        // a big jump between two updates means a seek: arm again on the new line
        if (Math.abs(time - apPrevRef.current) > 0.5) apRef.current = -1;
        apPrevRef.current = time;
        const seg = tr[apRef.current];
        if (!seg) {
          const i = lineAt(time);
          if (i >= 0 && time < tr[i].start + off + tr[i].duration - 0.1) apRef.current = i;
        } else if (time >= seg.start + off + seg.duration - 0.03) {
          apRef.current = -1;
          playerRef.current?.pause();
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
  }, [lineAt]);

  const onEnded = useCallback(() => {
    if (videoIdRef.current) savePosition(videoIdRef.current, 0);
    playedRef.current = false;
  }, []);

  /* ── full screen ── */

  const enterFull = useCallback(() => {
    setFull(true);
    setSheet(null);
    try {
      const p = stageRef.current?.requestFullscreen?.();
      void p?.then(() => { if (settingsRef.current.land) void orientation()?.lock?.("landscape")?.catch(() => {}); }).catch(() => {});
    } catch { /* the CSS full screen still works */ }
  }, []);
  useEffect(() => {
    if (!full || !document.fullscreenElement) return;
    try { void orientation()?.lock?.(settings.land ? "landscape" : "portrait")?.catch(() => {}); } catch { /* ignore */ }
  }, [full, settings.land]);
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFull(false); };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && exitFull();
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("keydown", onKey);
    };
  }, [exitFull]);

  /* ── words, writing practice ── */

  const openWord = useCallback((tap: WordTap) => {
    resumeRef.current = resumeRef.current || playingRef.current;
    playerRef.current?.pause();
    setFixing(false);
    setWordTap(tap);
  }, []);
  const closeWord = useCallback(() => {
    setWordTap(null);
    if (resumeRef.current) playerRef.current?.play();
    resumeRef.current = false;
  }, []);

  const startWriting = useCallback(() => {
    if (!transcriptRef.current.length) return;
    setScreen("play");
    setSheet(null);
    setWordTap(null);
    exitFull();
    setWriting(Math.max(0, lineAt(curTimeRef.current)));
  }, [exitFull, lineAt]);
  const endWriting = useCallback(() => {
    segmentRef.current = null;
    setWriting(null);
    setSlow(false);
    playerRef.current?.pause();
  }, []);
  const playSentence = useCallback((i: number, slower: boolean) => {
    const item = transcriptRef.current[i];
    if (!item) return;
    const start = item.start + syncRef.current;
    setSlow(slower);
    segmentRef.current = { start, end: start + item.duration, armed: false };
    playerRef.current?.seek(start);
    playerRef.current?.play();
  }, []);

  // "automatic" and "two languages" are answered by what was actually heard
  const chosenLang = videoId ? loadSubLang(videoId) : "en";
  const subLang = detects(chosenLang) ? mainLang(transcript) ?? "en" : chosenLang;
  const saveMissed = useCallback((word: string, line: number) => {
    const id = videoIdRef.current;
    const item = transcriptRef.current[line];
    if (!id || !item || isBookmarked(word, id)) return;
    const chosen = loadSubLang(id);
    void translateWord(word, targetLang, item.lang ?? (detects(chosen) ? mainLang(transcriptRef.current) ?? "en" : chosen))
      .then((r) => addBookmark({ word, translation: r.translated, targetLang, videoId: id, videoTime: item.start, timestamp: Date.now(), sentence: item.text }))
      .catch(() => {});
  }, [addBookmark, isBookmarked, targetLang]);

  /* ── navigation, with the phone's Back button ── */

  const goScreen = useCallback((s: Screen) => {
    if (s !== "play") {
      playerRef.current?.pause();
      segmentRef.current = null;
      setWriting(null);
    }
    setSheet(null);
    setDrawer(false);
    setWordTap(null);
    setScreen(s);
  }, []);

  const deep = !!videoId || screenName !== "play" || full || !!sheet || !!wordTap || drawer || writing !== null;
  const pushed = useRef(false);
  const ignorePop = useRef(false);
  const back = useRef(() => {});
  back.current = () => {
    if (full) exitFull();
    else if (wordTap) closeWord();
    else if (sheet) setSheet(null);
    else if (drawer) setDrawer(false);
    else if (writing !== null) endWriting();
    else if (screenName === "queue") setScreen("lib");
    else if (screenName !== "play") setScreen("play");
    else if (videoId) closeVideo();
  };
  useEffect(() => {
    if (deep && !pushed.current) {
      pushed.current = true;
      try { history.pushState({ lt: 1 }, ""); } catch { /* ignore */ }
    } else if (!deep && pushed.current) {
      pushed.current = false;
      ignorePop.current = true;
      history.back();
    }
  }, [deep, videoId, screenName, full, sheet, wordTap, drawer, writing]);
  useEffect(() => {
    const onPop = () => {
      if (ignorePop.current) {
        ignorePop.current = false;
        return;
      }
      pushed.current = false;
      back.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // a swipe from the left edge opens the list of videos, like the cover of a book
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const p = e.touches[0];
    swipe.current = screenName === "play" && !full && !sheet && (drawer || p.clientX < 28) ? { x: p.clientX, y: p.clientY } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const from = swipe.current;
    swipe.current = null;
    if (!from) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - from.x;
    if (Math.abs(dx) < 60 || Math.abs(p.clientY - from.y) > 50) return;
    setDrawer(dx > 0);
  };

  /* ── what is on screen ── */

  const titles = useMemo(() => Object.fromEntries(library.map((e) => [e.id, e.title])) as Record<string, string>, [library]);
  const title = videoId ? titles[videoId] ?? (isLocalId(videoId) ? localNameFromId(videoId) : "YouTube") : t.appName;
  const otherLang = targetLang !== subLang || transcript.some((x) => x.lang && x.lang !== targetLang);
  const needTr = (showTr && otherLang) || sheet?.type === "text";
  const lineTranslations = useLineTranslations(videoId, transcript, targetLang, needTr);
  const showLineTr = showTr && otherLang;
  // a line already in the reader's language needs no translation under it
  const shownTranslations = useMemo(
    () => lineTranslations.map((x, i) => (transcript[i]?.lang === targetLang ? "" : x)),
    [lineTranslations, transcript, targetLang],
  );
  const saved = useMemo(() => new Set(bookmarks.map((b) => b.word.toLowerCase())), [bookmarks]);

  const current = lineAt(currentTime);
  const line = current >= 0 ? transcript[current] ?? null : null;
  const word = line ? findActiveWord(splitWords(line.text).length, line.start, line.duration, currentTime, syncOffset) : -1;
  const hasText = transcript.length > 0;
  const previous = useMemo(() => (videoId ? loadPrevious(videoId) : null), [videoId, transcript, sheet]);
  const differences = useMemo(() => (previous ? changedLines(previous, transcript) : []), [previous, transcript]);
  const making = jobs.some((j) => j.status === "running" || j.status === "queued");
  const rate = writing !== null && slow ? Math.min(0.6, settings.speed) : settings.speed;
  const busy = myJob?.status === "running" || myJob?.status === "queued";

  if (showOnboarding) return <Onboarding onComplete={() => setShowOnboarding(false)} />;

  const player = !videoId ? null : localUrl ? (
    <LocalPlayer
      key={videoId}
      ref={playerRef}
      src={localUrl}
      onTimeUpdate={onTime}
      onEnded={onEnded}
      playbackRate={rate}
      startAt={startAt}
      audioUrl={audio.audioUrl}
      nativeTrack={audio.nativeTrack}
      onTap={playPause}
      onRatio={setRatio}
    />
  ) : !isLocalId(videoId) ? (
    <VideoPlayer key={videoId} ref={playerRef} videoId={videoId} onTimeUpdate={onTime} onEnded={onEnded} playbackRate={rate} startAt={startAt} />
  ) : null;

  /** Progress (or "continue") above the subtitles while a long film is still being done. */
  const status = myJob && busy ? (
    <div className="status" role="status">
      <span>{myJob.status === "queued" ? t.queueWaiting : runningText(t, myJob, num)}</span>
      <button type="button" className="soft" onClick={() => stopJob(myJob.id)}>{t.stop}</button>
      {myJob.status === "running" && <i className={`bar2${myJob.phase === "downloading" ? " dl" : ""}`}><u style={{ width: `${barPercent(myJob)}%` }} /></i>}
    </div>
  ) : partial && localUrl && partial.doneUntil < partial.total - 1 ? (
    <div className="status" role="status">
      <span>
        {myJob?.status === "error" ? jobError(t, myJob.error) : t.partialStopped} <bdi>{num(formatTime(partial.doneUntil))}</bdi>
      </span>
      <button type="button" className="black" onClick={() => videoId && localFile && startMaking(videoId, localFile)}>{t.partialContinue}</button>
    </div>
  ) : previous && hasText ? (
    <div className="status" role="status">
      <span>{differences.length ? fill(t.cmpDone, { n: num(differences.length) }) : t.cmpSame}</span>
      <button type="button" className="black" onClick={() => setSheet({ type: "compare" })}>{t.cmpSee}</button>
    </div>
  ) : null;

  const addButtons = (
    <>
      <button type="button" className="black wide" onClick={() => pickOne()}>
        <Icon name="image" size={19} /> {t.pickVideoBig}
      </button>
      <form className="field" onSubmit={(e) => { e.preventDefault(); if (homeUrl.trim()) openLink(homeUrl.trim()); }}>
        <input value={homeUrl} onChange={(e) => { setHomeUrl(e.target.value); setLinkError(""); }} dir={homeUrl ? "ltr" : "auto"} inputMode="url" placeholder={t.pasteUrl} aria-label={t.youtubeUrl} />
        <button type="submit" className="black" disabled={!homeUrl.trim()}>{t.load}</button>
      </form>
      {linkError && <p className="hint center bad" role="alert">{linkError}</p>}
    </>
  );

  let body: React.ReactNode;
  if (!videoId) {
    const recent = sortedLibrary(library).slice(0, 5);
    body = (
      <div className="feed home">
        <div className="big-title">
          <h2>{t.appName}</h2>
          <p>{t.emptyState}</p>
        </div>
        {addButtons}
        {recent.length > 0 && (
          <div className="card gap">
            <h4>{t.recentTitle}</h4>
            {recent.map((e) => (
              <button type="button" className="row" key={e.id} onClick={() => void openEntry(e)}>
                <span className="tile ico">{e.thumb ? <img src={e.thumb} alt="" /> : <Icon name="audio-lines" size={20} />}</span>
                <span className="nm">
                  <b dir="auto">{e.title}</b>
                  <small className={e.lines > 0 ? "g" : ""}>{e.lines > 0 ? t.hasSubs : t.noSubs}</small>
                </span>
              </button>
            ))}
          </div>
        )}
        <UpdateBanner onOpen={() => goScreen("set")} />
        <InstallPrompt />
      </div>
    );
  } else if (writing !== null && hasText) {
    body = (
      <Dictation
        key={videoId}
        transcript={transcript}
        translations={lineTranslations}
        from={writing}
        onPlay={playSentence}
        onSaveWord={saveMissed}
        onEnd={endWriting}
      />
    );
  } else if (hasText) {
    body = (
      <>
        {query !== null && (
          <label className="field find">
            <Icon name="search" size={18} />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchTranscript} aria-label={t.searchTranscript} dir="auto" autoFocus />
            <button type="button" className="ib" onClick={() => setQuery(null)} aria-label={t.close}><Icon name="x" size={18} /></button>
          </label>
        )}
        {settings.showSubs ? (
          <Feed
            key={videoId}
            transcript={transcript}
            translations={shownTranslations}
            showTranslation={showLineTr}
            current={current}
            word={word}
            style={settings.style}
            saved={saved}
            query={query ?? ""}
            onWord={openWord}
            onLine={goToLine}
            onFullText={() => setSheet({ type: "text" })}
            status={status}
            live={myJob?.status === "running"}
            playing={isPlaying}
          />
        ) : (
          <div className="feed">
            {status}
            <p className="empty">{t.subsHidden}</p>
            <button type="button" className="soft wide" onClick={() => patchSettings({ showSubs: true })}>{t.showSubs}</button>
          </div>
        )}
      </>
    );
  } else {
    const failed = myJob?.status === "error";
    body = (
      <div className="feed none">
        {loading ? (
          <p className="empty" role="status">{t.loadingTranscript}</p>
        ) : localUrl ? (
          busy ? (
            <>
              {status}
              {myJob!.status === "running" && <Listening />}
            </>
          ) : (
            <>
              <p className={`empty${failed ? " bad" : ""}`} role={failed ? "alert" : undefined}>
                {failed ? jobError(t, myJob!.error) : t.genHint}
              </p>
              {failed && myJob!.detail && myJob!.error !== "net" && <p className="hint center" dir="ltr">{myJob!.detail}</p>}
              {failed && myJob!.error === "pick-track" ? (
                <button type="button" className="black wide" onClick={() => void chooseFor(videoId)}>{t.chooseAudio}</button>
              ) : (
                <button type="button" className="black wide" onClick={() => localFile && (failed ? void retryJob(videoId) : askMake(videoId, localFile))}>
                  <Icon name="captions" size={19} /> {failed ? t.retry : t.genButton}
                </button>
              )}
              {failed && <button type="button" className="soft wide" onClick={() => localFile && setSheet({ type: "make", id: videoId, file: localFile })}>{t.makeTitle}</button>}
              {previous && <button type="button" className="soft wide" onClick={restorePrevious}>{t.cmpBack}</button>}
              <button type="button" className="soft wide" onClick={() => setSheet({ type: "import" })}>{t.importTitle}</button>
            </>
          )
        ) : (
          <>
            <p className="empty" role={fetchError ? "alert" : undefined}>{fetchError ?? t.errNoCaptions}</p>
            <p className="hint center">{t.ytFailedHow}</p>
            <button type="button" className="black wide" onClick={() => setSheet({ type: "import" })}>{t.importTitle}</button>
            <button type="button" className="soft wide" onClick={() => void openYouTube(videoId)}>{t.retry}</button>
          </>
        )}
      </div>
    );
  }

  const wordProps = wordTap && videoId && transcript[wordTap.line] && {
    tap: wordTap,
    item: transcript[wordTap.line],
    sentenceTranslation: lineTranslations[wordTap.line] || undefined,
    targetLang,
    sourceLang: transcript[wordTap.line].lang ?? subLang,
    videoId,
    onEdit: correctLine,
    onFix: () => {
      setFixing(true);
      exitFull();
    },
    fixNow: fixing,
    onClose: closeWord,
  };

  const closeSheet = () => setSheet(null);
  const openSheet = (type: "add" | "link" | "lang" | "sync" | "import" | "text" | "audio") => () => setSheet({ type });

  const moreSheet = (
    <Sheet open title={<bdi>{title}</bdi>} onClose={closeSheet}>
      {writing === null && <Item icon="maximize-2" label={t.fullscreen} onClick={enterFull} />}
      {audio.tracks.length > 1 && <Item icon="volume-2" label={t.trackTitle} onClick={openSheet("audio")} />}
      <Item icon="repeat" label={t.loopLine} on={settings.repeat} onClick={() => { patchSettings({ repeat: !settings.repeat }); closeSheet(); }} />
      <Item icon="languages" label={t.lineTranslation} on={showTr} onClick={() => { changeShowTr(!showTr); closeSheet(); }} />
      {hasText && (
        <>
          <Item icon="search" label={t.searchTranscript} onClick={() => { setQuery(""); patchSettings({ showSubs: true }); closeSheet(); }} />
          <Item icon="text-quote" label={t.fullText} onClick={openSheet("text")} />
          <Item icon="pencil" label={t.editLine} onClick={() => { playerRef.current?.pause(); setSheet({ type: "line", index: Math.max(0, current) }); }} />
          <Item icon="clock" label={t.syncLabel} onClick={openSheet("sync")} />
        </>
      )}
      <Item icon="captions" label={t.subStyle} onClick={() => goScreen("set")} />
      {hasText && (
        <>
          <Item icon="download" label={t.downloadSrt} onClick={() => downloadText(`${safeFileName(title)}.srt`, toSrt(transcript), "application/x-subrip")} />
          {lineTranslations.some(Boolean) && (
            <Item icon="download" label={t.downloadSrtTr} onClick={() => downloadText(`${safeFileName(title)}-${targetLang}.srt`, toSrt(transcript, lineTranslations), "application/x-subrip")} />
          )}
        </>
      )}
      <Item icon="upload" label={t.importTitle} onClick={openSheet("import")} />
      {hasText && !(myJob?.status === "running" || myJob?.status === "queued") && (
        <Item icon="refresh-cw" label={videoId && isLocalId(videoId) ? t.redo : t.replaceSubs} onClick={replaceSubs} />
      )}
      <Item icon="list-plus" label={t.queueTitle} onClick={() => goScreen("queue")} />
      <Item icon="house" label={t.home} onClick={closeVideo} />
    </Sheet>
  );

  const page = (s: Screen) => `scr${screenName === s ? " on" : ""}`;
  const nav = screenName === "queue" ? "lib" : screenName;
  const navLabel: Record<Screen, string> = { play: t.navPlay, lib: t.library, queue: t.queueTitle, prac: t.navPractice, set: t.settings };

  return (
    <div className={`ou${full ? " full-on" : ""}${writing !== null ? " writing" : ""}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <input ref={fileRef} type="file" accept="video/*,audio/*" hidden onChange={onPicked} data-testid="pick-one" />
      <input ref={manyRef} type="file" accept="video/*,audio/*" multiple hidden onChange={onPickedMany} data-testid="pick-many" />

      <div className="screens">
        <main className={`${page("play")} play`}>
          <PlayScreen
            player={player}
            youtube={!!videoId && !isLocalId(videoId)}
            title={title}
            ratio={ratio}
            stageRef={stageRef}
            full={full}
            writing={writing !== null}
            playing={isPlaying}
            time={currentTime}
            duration={duration}
            settings={settings}
            onSettings={patchSettings}
            showTr={showTr}
            onShowTr={changeShowTr}
            hasText={hasText}
            line={line}
            lineIndex={current}
            word={word}
            translation={showLineTr ? shownTranslations[current] : undefined}
            saved={saved}
            tracks={localUrl ? audio.tracks : []}
            track={audio.current}
            onTrack={audio.select}
            trackProgress={audio.progress}
            needsTrack={audio.needsChoice && !hasText}
            onPlayPause={playPause}
            onSeek={seek}
            onPrev={prev}
            onNext={next}
            onWrite={startWriting}
            onFull={enterFull}
            onExitFull={exitFull}
            onDrawer={() => setDrawer(true)}
            onDetail={() => videoId && setSheet({ type: "more" })}
            onAdd={openSheet("add")}
            onAudio={openSheet("audio")}
            onWord={openWord}
            onCloseWord={closeWord}
            tones={toneOrder(transcript)}
            wordPill={full && wordProps ? <WordSheet {...wordProps} variant="pill" /> : null}
          >
            {body}
          </PlayScreen>
        </main>

        {screenName === "lib" && (
            <LibraryScreen
              entries={library}
              jobs={jobs}
              currentId={videoId}
              onOpen={(e) => void openEntry(e)}
              onMake={(e) => void makeEntry(e)}
              onQueue={() => setScreen("queue")}
              onGallery={() => pickOne()}
              onMany={pickMany}
              onLink={openSheet("link")}
              onRename={(id, name) => setLibrary(renameEntry(id, name))}
              onDelete={(id) => void deleteEntry(id)}
              onDeleteSubs={removeSubs}
              onDeleteAll={() => void deleteAll()}
            />
        )}
        {screenName === "queue" && (
            <QueueScreen
              jobs={jobs}
              library={library}
              awake={settings.awake}
              onAwake={(awake) => patchSettings({ awake })}
              onBack={() => setScreen("lib")}
              onAdd={pickMany}
              onOpen={openById}
              onChoose={(id) => void chooseFor(id)}
              onPickFile={(id) =>
                void (async () => {
                  const file = await loadVideo(id, true);
                  if (file) attachFile(id, file);
                  else pickOne({ id, open: false });
                })()
              }
            />
        )}
        {screenName === "prac" && (
            <PracticeScreen
              videoId={videoId}
              title={title}
              hasSubs={hasText}
              titles={titles}
              onWrite={startWriting}
              onOpenAt={(id, time) => {
                savePosition(id, time);
                if (id === videoIdRef.current) {
                  seek(time);
                  setScreen("play");
                } else openById(id);
              }}
            />
        )}
        {screenName === "set" && (
            <SettingsScreen
              settings={settings}
              onChange={patchSettings}
              showTr={showTr}
              onShowTr={changeShowTr}
              targetLang={targetLang}
              onTargetLang={openSheet("lang")}
            />
        )}
      </div>

      <nav className="nav" dir="ltr">
        {NAV.map(([s, icon]) => (
          <button type="button" key={s} className={nav === s ? "on" : ""} aria-current={nav === s ? "page" : undefined} aria-label={navLabel[s]} title={navLabel[s]} onClick={() => goScreen(s)}>
            <Icon name={icon} size={24} />
          </button>
        ))}
      </nav>

      {drawer && (
        <>
          <div className="scrim" onClick={() => setDrawer(false)} role="presentation" />
          <aside className="drawer" role="dialog" aria-modal="true" aria-label={t.recentTitle}>
            <h3 dir="ltr">LinguaTube</h3>
            <p>{t.recentTitle}</p>
            <div className="list">
              {sortedLibrary(library).map((e) => (
                <button type="button" key={e.id} className={e.id === videoId ? "on" : ""} onClick={() => void openEntry(e)}>
                  <span dir="auto">{e.title}</span>
                  {e.lines > 0 && <i className="ok"><Icon name="check" size={10} weight={3.6} /></i>}
                </button>
              ))}
              {!library.length && <p>{t.libEmpty}</p>}
            </div>
            <button type="button" className="black new" onClick={() => { setDrawer(false); setSheet({ type: "add" }); }}>
              <Icon name="plus" size={18} weight={2.4} /> {t.addVideo}
            </button>
          </aside>
        </>
      )}

      {sheet?.type === "add" && <AddSheet onGallery={() => pickOne()} onMany={pickMany} onLink={openSheet("link")} onClose={closeSheet} />}
      {sheet?.type === "link" && <LinkSheet error={linkError} onOpen={openLink} onClose={() => { setLinkError(""); closeSheet(); }} />}
      {sheet?.type === "more" && moreSheet}
      {sheet?.type === "audio" && (
        <AudioSheet tracks={audio.tracks} current={audio.current} onSelect={audio.select} progress={audio.progress} failed={audio.failed} onClose={closeSheet} />
      )}
      {sheet?.type === "lang" && (
        <LangSheet value={targetLang} onSelect={(c) => { setTargetLang(c); saveTargetLang(c); closeSheet(); }} onClose={closeSheet} />
      )}
      {sheet?.type === "make" && (
        <MakeSheet
          key={sheet.id}
          title={sheet.again ? t.redoTitle : t.makeTitle}
          again={sheet.again}
          file={sheet.file}
          settings={settings}
          initialLang={loadSubLang(sheet.id)}
          initialTrack={loadSubTrack(sheet.id)}
          initialModel={jobs.find((j) => j.id === sheet.id)?.model}
          targetLang={targetLang}
          showTr={showTr}
          onStart={(c) => {
            applyChoice(c);
            saveSubChoice(sheet.id, c.lang, c.track);
            if (sheet.again) {
              // a half-finished attempt must not replace the good text kept from before it
              const old = loadPartial(sheet.id) && loadPrevious(sheet.id) ? null : loadCachedTranscript(sheet.id);
              removeSubs(sheet.id);
              if (old) savePrevious(sheet.id, old);
            }
            startMaking(sheet.id, sheet.file, { model: c.model, short: c.short });
            closeSheet();
          }}
          onClose={closeSheet}
        />
      )}
      {sheet?.type === "bulk" && (
        <MakeSheet
          title={fill(t.bulkTitle, { n: num(sheet.files.length) })}
          file={null}
          settings={settings}
          initialLang="en"
          initialTrack={null}
          targetLang={targetLang}
          showTr={showTr}
          onStart={(c) => {
            applyChoice(c);
            addMany(sheet.files, c.lang, { model: c.model, short: c.short });
          }}
          onClose={closeSheet}
        />
      )}
      {sheet?.type === "reline" && transcript[sheet.index] && videoId && localFile && (
        <RelineSheet
          item={transcript[sheet.index]}
          file={localFile}
          lang={transcript[sheet.index].lang ?? subLang}
          track={loadSubTrack(videoId)}
          used={jobs.find((j) => j.id === videoId)?.model}
          settings={settings}
          busy={making}
          onPlay={() => playSentence(sheet.index, false)}
          onTake={(text) => editLine(sheet.index, text)}
          onAll={replaceSubs}
          onClose={closeSheet}
        />
      )}
      {sheet?.type === "compare" && previous && (
        <CompareSheet
          changes={differences}
          onJump={(i) => { closeSheet(); goToLine(i); }}
          onBack={restorePrevious}
          onKeep={keepNew}
          onClose={closeSheet}
        />
      )}
      {sheet?.type === "line" && transcript[sheet.index] && (
        <LineSheet
          item={transcript[sheet.index]}
          index={sheet.index}
          onSave={editLine}
          onSetTime={setLineTime}
          onDelete={(i) => editLine(i, null)}
          onAgain={videoId && isLocalId(videoId) && localFile ? () => setSheet({ type: "reline", index: sheet.index }) : undefined}
          onClose={closeSheet}
        />
      )}
      {sheet?.type === "sync" && <SyncSheet transcript={transcript} offset={syncOffset} onOffset={changeSync} onRetime={retime} onClose={closeSheet} />}
      {sheet?.type === "import" && <ImportSheet onText={importText} onFile={importFile} onClose={closeSheet} />}
      {sheet?.type === "text" && (
        <TextSheet
          transcript={transcript}
          translations={lineTranslations}
          targetLang={targetLang}
          sourceLang={subLang}
          fileBase={title}
          current={current}
          playing={isPlaying}
          onToggle={playPause}
          onSkip={(by) => seek(Math.max(0, curTimeRef.current + by))}
          onLine={goToLine}
          onClose={closeSheet}
        />
      )}
      {!full && wordProps && <WordSheet {...wordProps} variant="sheet" />}
      {/* not on top of something the person is in the middle of */}
      <UpdatePrompt hold={full || !!sheet || !!wordTap} />

      <div className={`toast${toast ? " on" : ""}`} role="status">{toast}</div>
    </div>
  );
}

export default App;
