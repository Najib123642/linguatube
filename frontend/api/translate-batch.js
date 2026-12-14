// Vercel serverless function: POST /api/translate-batch  { lines: string[], targetLang }
// Translates subtitle lines (max 40 lines per call) with limited parallelism.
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

async function translateOne(text, lang) {
  try {
    return await translateFree(text, lang);
  } catch {
    const r = await translate(text, { to: lang });
    return r.text;
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { lines, targetLang } = req.body || {};
  const lang = String(targetLang || "fa").replace(/[^a-zA-Z-]/g, "").slice(0, 8) || "fa";

  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 40) {
    return res.status(400).json({ error: "lines must be an array of 1-40 strings" });
  }
  const clean = lines.map((l) => (typeof l === "string" ? l.trim().slice(0, 300) : ""));

  const out = new Array(clean.length).fill("");
  let next = 0;
  let failures = 0;

  async function worker() {
    while (next < clean.length) {
      const i = next++;
      if (!clean[i]) continue;
      try {
        out[i] = await translateOne(clean[i], lang);
      } catch {
        failures++;
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));

  if (failures === clean.filter(Boolean).length && failures > 0) {
    return res.status(502).json({ error: "Translation failed" });
  }
  return res.status(200).json({ translations: out });
}
