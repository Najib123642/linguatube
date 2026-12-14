import type { TranscriptItem } from "./types";

/** "01:02:03,500" | "02:03.5" | "1:05" -> seconds */
function parseClock(s: string): number {
  const parts = s.trim().replace(",", ".").split(":").map(parseFloat);
  if (parts.some((n) => Number.isNaN(n))) return NaN;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

function cleanText(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CUE_RE =
  /((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;

function parseCues(text: string): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const blocks = text.split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const idx = lines.findIndex((l) => CUE_RE.test(l));
    if (idx === -1) continue;
    const m = lines[idx].match(CUE_RE)!;
    const start = parseClock(m[1]);
    const end = parseClock(m[2]);
    const body = cleanText(lines.slice(idx + 1).join(" "));
    if (!body || Number.isNaN(start) || Number.isNaN(end)) continue;
    items.push({ text: body, start, duration: Math.max(0.5, end - start) });
  }
  return items;
}

/** YouTube "Show transcript" copy: "0:05\nHello\n0:09\nworld" or "0:05 Hello" */
function parseYouTubeCopy(text: string): TranscriptItem[] {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const stamps: { start: number; text: string }[] = [];
  const ONLY = /^(\d{1,2}(?::\d{2}){1,2})$/;
  const INLINE = /^(\d{1,2}(?::\d{2}){1,2})\s+(.+)$/;

  let current: { start: number; parts: string[] } | null = null;
  const flush = () => {
    if (current) {
      const t = cleanText(current.parts.join(" "));
      if (t) stamps.push({ start: current.start, text: t });
    }
    current = null;
  };

  for (const line of lines) {
    const only = line.match(ONLY);
    const inline = line.match(INLINE);
    if (only) {
      flush();
      current = { start: parseClock(only[1]), parts: [] };
    } else if (inline) {
      flush();
      current = { start: parseClock(inline[1]), parts: [inline[2]] };
    } else if (current) {
      current.parts.push(line);
    }
  }
  flush();

  return stamps.map((s, i) => {
    const next = stamps[i + 1]?.start;
    const duration = next !== undefined ? Math.min(Math.max(next - s.start, 0.5), 10) : 4;
    return { text: s.text, start: s.start, duration };
  });
}

/** Accepts .srt, .vtt, or text copied from YouTube's "Show transcript" panel. */
export function parseTranscriptText(raw: string): TranscriptItem[] {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  const items = CUE_RE.test(text) ? parseCues(text) : parseYouTubeCopy(text);
  return items.sort((a, b) => a.start - b.start);
}

/** YouTube json3 events (from /api/timedtext) -> transcript items */
export function fromJson3(events: any[]): TranscriptItem[] {
  return events
    .filter((e) => e.segs && e.tStartMs !== undefined)
    .map((e) => ({
      text: e.segs.map((s: any) => s.utf8 || "").join("").replace(/\n/g, " ").trim(),
      start: e.tStartMs / 1000,
      duration: (e.dDurationMs || 3000) / 1000,
    }))
    .filter((s) => s.text.length > 0);
}
