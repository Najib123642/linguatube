/**
 * Reads the audio of a (possibly multi-GB) movie in small pieces with ffmpeg.wasm.
 *
 * The file is mounted with WORKERFS, which reads it lazily from disk: it is never
 * copied into memory. Each call to `get()` decodes one slice to 16 kHz mono PCM.
 * ffmpeg handles mkv/mp4/avi/mov/webm and codecs the browser itself cannot decode (AC3, DTS…).
 */
import { FFmpeg } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";

const SAMPLE_RATE = 16000;

export interface AudioSource {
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

export async function openFfmpegSource(file: File, onLoaded?: () => void): Promise<AudioSource> {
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

    // Probe: with no output file ffmpeg prints the stream info and exits with an error code.
    log = "";
    await ffmpeg.exec(["-hide_banner", "-i", "/in/input"]);
    if (!/Stream #\d+:\d+.*Audio:/.test(log)) throw new Error("no-audio");
    const duration = parseDuration(log);

    let n = 0;
    return {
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
          "-map", "0:a:0",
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
  } catch (err) {
    dispose();
    if (err instanceof Error && err.message === "no-audio") throw err;
    throw new Error("decode");
  }
}
