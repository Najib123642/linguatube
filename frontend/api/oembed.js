// Vercel serverless function: GET /api/oembed?v=VIDEO_ID  ->  { title, author }
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "s-maxage=86400, stale-while-revalidate=604800");
  const v = String(req.query.v || "");
  if (!/^[a-zA-Z0-9_-]{11}$/.test(v)) return res.status(400).json({ error: "Invalid video ID" });
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      "https://www.youtube.com/watch?v=" + v
    )}&format=json`;
    const r = await fetch(url);
    if (!r.ok) return res.status(404).json({ error: "Not found" });
    const data = await r.json();
    return res.status(200).json({ title: data.title, author: data.author_name });
  } catch {
    return res.status(502).json({ error: "oEmbed failed" });
  }
}
