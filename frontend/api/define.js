// Vercel serverless function: GET /api/define?word=hello  -> { word, meanings: [{ pos, definition, example }] }
export default async function handler(req, res) {
  const word = String(req.query?.word || "").toLowerCase().replace(/[^a-z'-]/g, "").slice(0, 40);
  if (!word) return res.status(400).json({ error: "word is required" });

  try {
    const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (r.status === 404) return res.status(404).json({ error: "not found" });
    if (!r.ok) return res.status(502).json({ error: "upstream" });
    const data = await r.json();
    const meanings = [];
    for (const entry of Array.isArray(data) ? data : []) {
      for (const m of entry.meanings || []) {
        const d = (m.definitions || [])[0];
        if (!d?.definition) continue;
        meanings.push({ pos: m.partOfSpeech || "", definition: d.definition, example: d.example || "" });
        if (meanings.length >= 3) break;
      }
      if (meanings.length >= 3) break;
    }
    if (meanings.length === 0) return res.status(404).json({ error: "not found" });
    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    return res.status(200).json({ word, meanings });
  } catch {
    return res.status(502).json({ error: "upstream" });
  }
}
