/**
 * Reads the audio of a (possibly multi-GB) movie in small pieces with ffmpeg.wasm.
 *
 * The file is mounted with WORKERFS, which reads it lazily from disk: it is never
 * copied into memory. Each call to `get()` decodes one slice to 16 kHz mono PCM.
 * ffmpeg handles mkv/mp4/avi/mov/webm and codecs the browser itself cannot decode (AC3, DTS…),
 * and it can pick ANY audio track (dubbed movies carry several languages).
 */
import { FFmpeg } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";

const SAMPLE_RATE = 16000;

export interface AudioTrackInfo {
  /** Position among the audio streams (what ffmpeg calls 0:a:N). */
  index: number;
  /** ISO 639 code from the file ("eng", "per"...) or "" when missing. */
  lang: string;
  title: string;
  codec: string;
  isDefault: boolean;
}

export interface AudioSource {
  /** All audio tracks of the file. */
  tracks: AudioTrackInfo[];
  /** The track this source decodes. */
  track: number;
  /** Length in seconds, or null if the container does not say. */
  duration: number | null;
  /** Seconds of audio per `get()` call. */
  chunkLen: number;
  get(start: number, len: number): Promise<Float32Array>;
  dispose(): void;
}

function parseDuration(log: string): number | null {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  if (!m) return null;
  const d = +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]);
  return Number.isFinite(d) && d > 0 ? d : null;
}

/** Reads the "Stream #0:1(eng): Audio: ac3 … (default)" lines (and their title) out of `ffmpeg -i` output. */
export function parseAudioTracks(log: string): AudioTrackInfo[] {
  const out: AudioTrackInfo[] = [];
  let last: AudioTrackInfo | null = null;
  for (const line of log.split("\n")) {
    const st = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\((\w*)\))?[^:]*:\s*(\w+):\s*(\w+)/.exec(line);
    if (st) {
      if (st[2] === "Audio") {
        const lang = (st[1] || "").toLowerCase();
        last = { index: out.length, lang: lang === "und" ? "" : lang, title: "", codec: st[3], isDefault: /\(default\)/.test(line) };
        out.push(last);
      } else last = null;
      continue;
    }
    const ti = /^\s+title\s*:\s*(.+)$/.exec(line);
    if (ti && last && !last.title) last.title = ti[1].trim();
  }
  return out;
}

const ENGLISH = new Set(["eng", "en", "english"]);

/** The English track, if the file says which one it is (language tag or title). */
export function findEnglishTrack(tracks: AudioTrackInfo[]): number | null {
  const byLang = tracks.find((t) => ENGLISH.has(t.lang));
  if (byLang) return byLang.index;
  const byTitle = tracks.find((t) => /\benglish\b|\beng\b|انگلیسی|انگلیسي/i.test(t.title));
  return byTitle ? byTitle.index : null;
}

/** The track the file plays by itself. */
export const defaultTrack = (tracks: AudioTrackInfo[]) => tracks.find((t) => t.isDefault)?.index ?? 0;

/** Loads ffmpeg, mounts the file and reads the stream list. The caller must call `dispose`. */
async function openProbe(file: File, onLoaded?: () => void) {
  const ffmpeg = new FFmpeg();
  let log = "";
  ffmpeg.on("log", ({ message }) => {
    if (log.length < 20000) log += message + "\n";
  });
  const dispose = () => {
    try {
      ffmpeg.terminate();
    } catch {
      /* already gone */
    }
  };
  try {
    await ffmpeg.load({ coreURL, wasmURL });
    onLoaded?.();
    await ffmpeg.createDir("/in");
    await ffmpeg.mount("WORKERFS" as never, { blobs: [{ name: "input", data: file }] }, "/in");
    log = "";
    // with no output file ffmpeg prints the stream info and exits with an error code
    await ffmpeg.exec(["-hide_banner", "-i", "/in/input"]);
    const tracks = parseAudioTracks(log);
    if (tracks.length === 0) throw new Error("no-audio");
    return { ffmpeg, tracks, duration: parseDuration(log), dispose };
  } catch (err) {
    dispose();
    if (err instanceof Error && err.message === "no-audio") throw err;
    throw new Error("decode");
  }
}

/** Just the list of audio tracks (cheap: only the file headers are read). */
export async function probeAudioTracks(file: File): Promise<AudioTrackInfo[]> {
  const p = await openProbe(file);
  p.dispose();
  return p.tracks;
}

/** Codecs the browser plays as they are, and the file that holds them without being re-encoded. */
const AS_IS: Record<string, { ext: string; type: string }> = {
  aac: { ext: "m4a", type: "audio/mp4" },
  mp3: { ext: "mp3", type: "audio/mpeg" },
  opus: { ext: "webm", type: "audio/webm" },
  vorbis: { ext: "webm", type: "audio/webm" },
};

/**
 * One audio track as a file of its own, so the browser can play it next to a video whose first track
 * is another language (browsers cannot switch tracks themselves). Copied as it is where possible, which
 * takes seconds even for a film; codecs the browser cannot play (AC3, DTS…) are turned into MP3.
 */
export async function extractTrack(
  file: File,
  track: number,
  onProgress: (ratio: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const p = await openProbe(file);
  const { ffmpeg } = p;
  const onAbort = () => p.dispose();
  signal?.addEventListener("abort", onAbort);
  try {
    if (signal?.aborted) throw new Error("aborted");
    ffmpeg.on("progress", ({ time }) => {
      if (p.duration && time > 0) onProgress(Math.min(0.99, time / 1e6 / p.duration));
    });
    const run = async (codec: string[], ext: string) => {
      const out = `track.${ext}`;
      const code = await ffmpeg.exec(["-i", "/in/input", "-vn", "-sn", "-dn", "-map", `0:a:${track}`, ...codec, "-y", out]);
      if (signal?.aborted) throw new Error("aborted");
      if (code !== 0) return null;
      const raw = (await ffmpeg.readFile(out).catch(() => null)) as Uint8Array | null;
      return raw && raw.byteLength > 1000 ? raw : null;
    };
    const as = AS_IS[p.tracks[track]?.codec];
    let raw = as ? await run(["-c:a", "copy"], as.ext) : null;
    let type = as?.type ?? "audio/mpeg";
    if (!raw) {
      // speech does not need more than this, and it is encoded several times faster
      raw = await run(["-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "48k"], "mp3");
      type = "audio/mpeg";
    }
    if (!raw) throw new Error("decode");
    onProgress(1);
    return new Blob([raw.slice().buffer], { type });
  } finally {
    signal?.removeEventListener("abort", onAbort);
    p.dispose();
  }
}

/**
 * `track`: a number, "auto" (the English track if the file marks one, else the first), or a function
 * that chooses from the list (and may throw to say "ask the person").
 */
export async function openFfmpegSource(
  file: File,
  onLoaded?: () => void,
  track: number | "auto" | ((tracks: AudioTrackInfo[]) => number) = "auto",
): Promise<AudioSource> {
  const { ffmpeg, tracks, duration, dispose } = await openProbe(file, onLoaded);
  let use: number;
  try {
    const want = typeof track === "function" ? track(tracks) : track === "auto" ? findEnglishTrack(tracks) ?? 0 : track;
    use = Math.min(Math.max(0, want), tracks.length - 1);
  } catch (err) {
    dispose();
    throw err;
  }
  let n = 0;
  return {
    tracks,
    track: use,
    duration,
    chunkLen: 300,
    dispose,
    async get(start: number, len: number) {
      const out = `chunk${n++}.pcm`;
      const code = await ffmpeg.exec([
        "-ss", start.toFixed(2),
        "-t", len.toFixed(2),
        "-i", "/in/input",
        "-vn", "-sn", "-dn",
        "-map", `0:a:${use}`,
        "-ac", "1",
        "-ar", String(SAMPLE_RATE),
        "-f", "s16le",
        "-y", out,
      ]);
      if (code !== 0) throw new Error("decode");
      const raw = (await ffmpeg.readFile(out)) as Uint8Array;
      await ffmpeg.deleteFile(out).catch(() => {});
      const bytes = raw.byteLength - (raw.byteLength % 2);
      const pcm = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + bytes));
      const f32 = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) f32[i] = pcm[i] / 32768;
      return f32;
    },
  };
}
