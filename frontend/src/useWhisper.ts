import { useCallback, useEffect, useRef, useState } from "react";
import type { TranscriptItem } from "./types";

export type WhisperPhase = "idle" | "decoding" | "downloading" | "transcribing" | "error";

export interface WhisperState {
  phase: WhisperPhase;
  progress: number; // 0..1 for the current phase
  error: string | null;
}

const SAMPLE_RATE = 16000;

/** Decode the audio track of a video/audio file to 16 kHz mono Float32. */
async function decodeAudio(file: File): Promise<Float32Array> {
  const Ctx: typeof AudioContext =
    window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new Ctx({ sampleRate: SAMPLE_RATE });
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    if (buf.numberOfChannels === 1) return buf.getChannelData(0).slice();
    const mono = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < buf.length; i++) mono[i] += data[i] / buf.numberOfChannels;
    }
    return mono;
  } finally {
    ctx.close().catch(() => {});
  }
}

export function useWhisper(onDone: (items: TranscriptItem[]) => void) {
  const [state, setState] = useState<WhisperState>({ phase: "idle", progress: 0, error: null });
  const workerRef = useRef<Worker | null>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const cancel = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setState({ phase: "idle", progress: 0, error: null });
  }, []);

  useEffect(() => () => workerRef.current?.terminate(), []);

  const start = useCallback(async (file: File) => {
    workerRef.current?.terminate();
    setState({ phase: "decoding", progress: 0, error: null });

    let audio: Float32Array;
    try {
      audio = await decodeAudio(file);
    } catch {
      setState({
        phase: "error",
        progress: 0,
        error: "decode",
      });
      return;
    }

    const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;

    worker.onmessage = (e: MessageEvent) => {
      const msg = e.data;
      if (msg.type === "download") {
        setState((s) =>
          s.phase === "transcribing"
            ? s
            : { phase: "downloading", progress: msg.progress / 100, error: null },
        );
      } else if (msg.type === "progress") {
        setState({ phase: "transcribing", progress: msg.progress, error: null });
      } else if (msg.type === "done") {
        worker.terminate();
        workerRef.current = null;
        setState({ phase: "idle", progress: 0, error: null });
        onDoneRef.current(msg.items as TranscriptItem[]);
      } else if (msg.type === "error") {
        worker.terminate();
        workerRef.current = null;
        setState({ phase: "error", progress: 0, error: "model" });
      }
    };
    worker.onerror = () => {
      worker.terminate();
      workerRef.current = null;
      setState({ phase: "error", progress: 0, error: "model" });
    };

    worker.postMessage({ type: "transcribe", audio }, [audio.buffer]);
  }, []);

  return { state, start, cancel };
}
