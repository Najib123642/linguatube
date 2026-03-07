import type { TranscriptItem, TranslationResult } from "./types";

const API_BASE = import.meta.env.VITE_API_URL || "/api";

// In dev, Vite proxies /yt-proxy -> youtube.com
// In production, the backend proxies /api/yt-proxy -> youtube.com
const YT_PROXY = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL}/yt-proxy`
  : "/yt-proxy";

/* ──────────────────────────────────────────────
   Client-side transcript fetching (proxied to avoid CORS)
   ────────────────────────────────────────────── */

export async function fetchTranscript(videoId: string): Promise<TranscriptItem[]> {
  const errors: string[] = [];

  // Method 1: YouTube timedtext API
  try {
    const segments = await fetchViaTimedText(videoId);
    if (segments.length > 0) return segments;
  } catch (err) {
    errors.push(`timedtext: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Method 2: YouTube page scraping (extract caption URL from page)
  try {
    const segments = await fetchViaPageScrape(videoId);
    if (segments.length > 0) return segments;
  } catch (err) {
    errors.push(`scrape: ${err instanceof Error ? err.message : String(err)}`);
  }

  const combined = errors.join(" | ");
  if (combined.includes("disabled")) {
    throw new Error("Transcripts are disabled for this video");
  }
  if (combined.includes("unavailable") || combined.includes("private")) {
    throw new Error("Video is unavailable or private");
  }
  throw new Error("No transcript found for this video");
}

async function fetchViaTimedText(videoId: string): Promise<TranscriptItem[]> {
  const res = await fetch(`${API_BASE}/timedtext?v=${videoId}&lang=en`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: "Unknown error" }));
    throw new Error(err.error || `Backend returned ${res.status}`);
  }

  const data = await res.json();
  if (!data.events || data.events.length === 0) {
    throw new Error("No timedtext captions available");
  }

  const segments: TranscriptItem[] = data.events
    .filter((e: any) => e.segs && e.tStartMs !== undefined)
    .map((e: any) => ({
      text: e.segs
        .map((s: any) => s.utf8 || "")
        .join("")
        .replace(/\n/g, " ")
        .trim(),
      start: e.tStartMs / 1000,
      duration: (e.dDurationMs || 3000) / 1000,
    }))
    .filter((s: TranscriptItem) => s.text.length > 0);

  if (segments.length > 0) {
    console.log(`[transcript] Got ${segments.length} segments via backend`);
    return segments;
  }

  throw new Error("No timedtext captions available");
}

async function fetchViaPageScrape(videoId: string): Promise<TranscriptItem[]> {
  const pageRes = await fetch(`${YT_PROXY}/watch?v=${videoId}`, {
    headers: { "Accept-Language": "en-US,en;q=0.9" },
  });
  const html = await pageRes.text();

  // Extract ytInitialPlayerResponse
  const startMarker = "var ytInitialPlayerResponse = ";
  const startIdx = html.indexOf(startMarker);
  if (startIdx === -1) throw new Error("No player response in page");

  const jsonStart = startIdx + startMarker.length;
  let depth = 0;
  let i = jsonStart;
  for (; i < html.length; i++) {
    if (html[i] === "{") depth++;
    if (html[i] === "}") {
      depth--;
      if (depth === 0) break;
    }
  }

  const playerData = JSON.parse(html.substring(jsonStart, i + 1));
  const captions =
    playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks;

  if (!captions || captions.length === 0) {
    throw new Error("No caption tracks found");
  }

  // Find best English track
  const enTrack =
    captions.find((t: any) => t.languageCode === "en" && t.kind !== "asr") ||
    captions.find((t: any) => t.languageCode === "en") ||
    captions[0];

  // Fetch the caption content (baseUrl is already a full YouTube URL)
  // We need to proxy this too - replace youtube.com with our proxy
  let captionUrl = enTrack.baseUrl as string;
  captionUrl = captionUrl.replace("https://www.youtube.com", YT_PROXY);

  const captionRes = await fetch(captionUrl);
  const xml = await captionRes.text();

  if (!xml || xml.length === 0) {
    throw new Error("Caption content is empty");
  }

  const regex =
    /<text start="([\d.]+)" dur="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g;
  const items: TranscriptItem[] = [];
  let m;
  while ((m = regex.exec(xml)) !== null) {
    const decoded = m[3]
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n/g, " ")
      .trim();
    if (decoded) {
      items.push({
        text: decoded,
        start: parseFloat(m[1]),
        duration: parseFloat(m[2]),
      });
    }
  }

  if (items.length === 0) {
    throw new Error("Could not parse caption XML");
  }

  console.log(`[transcript] Got ${items.length} segments via page scrape`);
  return items;
}

/* ──────────────────────────────────────────────
   Translation (still uses backend)
   ────────────────────────────────────────────── */

const translationCache = new Map<string, TranslationResult>();

let lastRequestTime = 0;
const MIN_INTERVAL = 600;

async function waitForRateLimit(): Promise<void> {
  const now = Date.now();
  const elapsed = now - lastRequestTime;
  if (elapsed < MIN_INTERVAL) {
    await new Promise((resolve) => setTimeout(resolve, MIN_INTERVAL - elapsed));
  }
  lastRequestTime = Date.now();
}

export async function translateWord(
  text: string,
  targetLang: string = "fa"
): Promise<TranslationResult> {
  const normalized = text.toLowerCase().trim();
  const key = `${normalized}:${targetLang}`;

  const cached = translationCache.get(key);
  if (cached) return cached;

  await waitForRateLimit();

  const res = await fetch(`${API_BASE}/translate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: normalized, targetLang }),
  });

  if (!res.ok) {
    throw new Error("Translation failed");
  }

  const result: TranslationResult = await res.json();
  translationCache.set(key, result);
  return result;
}
