import type { TranscriptItem } from "./types";

function stamp(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}

/** Build an .srt file. With `translations`, each cue gets a second line. */
export function toSrt(items: TranscriptItem[], translations?: string[]): string {
  return (
    items
      .map((it, i) => {
        const end = it.start + Math.max(0.5, it.duration);
        const tr = translations?.[i];
        return `${i + 1}\n${stamp(it.start)} --> ${stamp(end)}\n${it.text}${tr ? `\n${tr}` : ""}\n`;
      })
      .join("\n") + "\n"
  );
}

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim();
  return (cleaned || "subtitles").slice(0, 80);
}
