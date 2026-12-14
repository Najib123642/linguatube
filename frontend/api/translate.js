// Vercel serverless function: POST /api/translate  { text, targetLang }
import translate from "google-translate-api-x";

async function translateFree(text, targetLang) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
    targetLang
  )}&dt=t&q=${encodeURIComponent(text)}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  return data[0].map((seg) => seg[0]).join("");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { text, targetLang } = req.body || {};
  const lang = String(targetLang || "fa").replace(/[^a-zA-Z-]/g, "").slice(0, 8) || "fa";

  if (!text || typeof text !== "string" || text.trim().length === 0) {
    return res.status(400).json({ error: "Text is required" });
  }
  if (text.length > 500) {
    return res.status(400).json({ error: "Text too long (max 500 chars)" });
  }
  const clean = text.trim();

  try {
    const result = await translate(clean, { to: lang });
    return res.status(200).json({
      original: clean,
      translated: result.text,
      pronunciation: result.pronunciation || null,
    });
  } catch (err) {
    console.warn("google-translate-api-x failed:", err?.message);
  }

  try {
    const translated = await translateFree(clean, lang);
    return res.status(200).json({ original: clean, translated, pronunciation: null });
  } catch (err) {
    console.error("All translation methods failed:", err?.message);
    return res.status(500).json({ error: "Translation failed" });
  }
}
