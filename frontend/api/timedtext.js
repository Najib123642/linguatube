// Vercel serverless function: GET /api/timedtext?v=VIDEO_ID&lang=en
// Best-effort YouTube caption fetch via the Innertube "player" endpoint.
// YouTube may refuse datacenter IPs; the app then falls back to paste / subtitle file.

const PLAYER_URL = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
const CLIENT_VERSION = "20.10.38";

function pickTrack(tracks, lang) {
  const base = lang.split("-")[0];
  const manual = tracks.filter((t) => t.kind !== "asr");
  return (
    manual.find((t) => t.languageCode === lang) ||
    manual.find((t) => t.languageCode.startsWith(base)) ||
    tracks.find((t) => t.languageCode === lang) ||
    tracks.find((t) => t.languageCode.startsWith(base)) ||
    null
  );
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");

  const v = String(req.query.v || "");
  const lang = String(req.query.lang || "en").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 10) || "en";
  if (!/^[a-zA-Z0-9_-]{11}$/.test(v)) {
    return res.status(400).json({ error: "Invalid video ID", code: "bad_id" });
  }

  try {
    const playerRes = await fetch(PLAYER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": `com.google.android.youtube/${CLIENT_VERSION} (Linux; U; Android 14) gzip`,
        "X-Youtube-Client-Name": "3",
        "X-Youtube-Client-Version": CLIENT_VERSION,
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "ANDROID",
            clientVersion: CLIENT_VERSION,
            androidSdkVersion: 34,
            hl: "en",
            gl: "US",
          },
        },
        videoId: v,
      }),
    });

    if (!playerRes.ok) {
      return res.status(502).json({ error: `YouTube returned ${playerRes.status}`, code: "blocked" });
    }

    const player = await playerRes.json();
    const status = player?.playabilityStatus?.status;
    if (status === "LOGIN_REQUIRED") {
      return res.status(502).json({ error: "YouTube blocked the server request", code: "blocked" });
    }
    if (status && status !== "OK") {
      return res.status(404).json({ error: "Video is unavailable or private", code: "unavailable" });
    }

    const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!tracks || tracks.length === 0) {
      return res.status(404).json({ error: "No captions for this video", code: "no_captions" });
    }

    const track = pickTrack(tracks, lang);
    if (!track?.baseUrl) {
      return res.status(404).json({ error: "No captions in this language", code: "no_captions" });
    }

    const capUrl = new URL(track.baseUrl);
    if (!capUrl.hostname.endsWith("youtube.com")) {
      return res.status(502).json({ error: "Unexpected caption host", code: "blocked" });
    }
    capUrl.searchParams.set("fmt", "json3");

    const capRes = await fetch(capUrl.toString());
    const text = await capRes.text();
    if (!capRes.ok || !text) {
      return res.status(502).json({ error: "Caption download failed", code: "blocked" });
    }

    const data = JSON.parse(text);
    if (!data.events || data.events.length === 0) {
      return res.status(404).json({ error: "Captions are empty", code: "no_captions" });
    }
    return res.status(200).json(data);
  } catch (err) {
    return res.status(502).json({ error: "Caption fetch failed: " + (err?.message || err), code: "blocked" });
  }
}
