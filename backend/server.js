const express = require("express");
const cors = require("cors");
const translate = require("google-translate-api-x");
const { exec } = require("child_process");
const { promisify } = require("util");
const fs = require("fs");
const path = require("path");
const os = require("os");

const execAsync = promisify(exec);
const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

/* ──────────────────────────────────────────────
   YouTube proxy (avoids CORS for client-side transcript fetching)
   ────────────────────────────────────────────── */

app.use("/api/yt-proxy", async (req, res) => {
  const ytUrl = `https://www.youtube.com${req.url}`;
  try {
    const ytRes = await fetch(ytUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    const contentType = ytRes.headers.get("content-type") || "text/plain";
    res.set("Content-Type", contentType);
    const body = await ytRes.text();
    res.send(body);
  } catch (err) {
    res.status(502).json({ error: "YouTube proxy failed: " + err.message });
  }
});

/* ──────────────────────────────────────────────
   YouTube transcript endpoint (yt-dlp primary, timedtext fallback)
   ────────────────────────────────────────────── */

app.get("/api/timedtext", async (req, res) => {
  const { v, lang = "en" } = req.query;
  if (!v || typeof v !== "string") {
    return res.status(400).json({ error: "Video ID (v) is required" });
  }

  // Sanitize inputs to prevent command injection
  const videoId = v.replace(/[^a-zA-Z0-9_-]/g, "");
  if (videoId !== v) return res.status(400).json({ error: "Invalid video ID" });
  const safeLang = String(lang).replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 10);

  // Method 1: yt-dlp (most reliable)
  try {
    const tmpBase = path.join(os.tmpdir(), `ytsub_${videoId}`);
    const subFile = `${tmpBase}.${safeLang}.json3`;

    // Clean up any leftover file
    try { fs.unlinkSync(subFile); } catch {}

    await execAsync(
      `yt-dlp --write-sub --write-auto-sub --sub-lang "${safeLang}" --skip-download --sub-format json3 --no-warnings -o "${tmpBase}" "https://www.youtube.com/watch?v=${videoId}"`,
      { timeout: 30000 }
    );

    if (fs.existsSync(subFile)) {
      const raw = fs.readFileSync(subFile, "utf8");
      fs.unlinkSync(subFile);
      const data = JSON.parse(raw);
      if (data.events && data.events.length > 0) {
        console.log(`[timedtext] yt-dlp got ${data.events.length} events for ${videoId}`);
        return res.json(data);
      }
    }
  } catch (err) {
    console.warn("[timedtext] yt-dlp failed:", (err.message || "").slice(0, 200));
  }

  // Method 2: YouTube timedtext API (direct fetch, multiple lang variants)
  const langs = safeLang === "en" ? ["en", "en-US", "en-GB", "a.en"] : [safeLang];
  for (const l of langs) {
    try {
      const url = `https://www.youtube.com/api/timedtext?lang=${l}&v=${videoId}&fmt=json3&xorb=2&xobt=3&xovt=3`;
      const response = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
          Accept: "*/*",
          Referer: `https://www.youtube.com/watch?v=${videoId}`,
          Origin: "https://www.youtube.com",
        },
      });

      const text = await response.text();
      if (text && text.length > 10) {
        const data = JSON.parse(text);
        if (data.events && data.events.length > 0) {
          console.log(`[timedtext] API got ${data.events.length} events via lang=${l}`);
          return res.json(data);
        }
      }
    } catch {}
  }

  res.status(404).json({ error: "No transcript found" });
});

/* ──────────────────────────────────────────────
   Free Google Translate fallback
   ────────────────────────────────────────────── */

async function translateFree(text, targetLang) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return {
    text: data[0].map((seg) => seg[0]).join(""),
    pronunciation: null,
  };
}

/* ──────────────────────────────────────────────
   Routes
   ────────────────────────────────────────────── */

app.post("/api/translate", async (req, res) => {
  const { text, targetLang } = req.body;
  const lang = targetLang || "fa";

  if (!text || typeof text !== "string" || text.trim().length === 0) {
    return res.status(400).json({ error: "Text is required" });
  }

  if (text.length > 500) {
    return res.status(400).json({ error: "Text too long (max 500 chars)" });
  }

  const cleanText = text.trim();

  // Method 1: google-translate-api-x
  try {
    const result = await translate(cleanText, { to: lang });
    return res.json({
      original: cleanText,
      translated: result.text,
      pronunciation: result.pronunciation || null,
    });
  } catch (err) {
    console.warn("google-translate-api-x failed:", err.message);
  }

  // Method 2: Free Google Translate endpoint
  try {
    const result = await translateFree(cleanText, lang);
    return res.json({
      original: cleanText,
      translated: result.text,
      pronunciation: result.pronunciation || null,
    });
  } catch (err) {
    console.error("All translation methods failed:", err.message);
    return res.status(500).json({ error: "Translation failed" });
  }
});

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    mode: "client-side-transcript",
    timestamp: new Date().toISOString(),
  });
});

/* ──────────────────────────────────────────────
   Serve frontend build in production
   ────────────────────────────────────────────── */

const frontendDist = path.join(__dirname, "..", "frontend", "dist");
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(frontendDist, "index.html"));
  });
  console.log("Serving frontend from", frontendDist);
}

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
