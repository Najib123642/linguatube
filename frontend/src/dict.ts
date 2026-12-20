/**
 * Offline English -> Persian dictionary (about 36,000 entries, Apache-2.0, see AI_HANDOFF.md).
 * Used only when the online translator cannot be reached. The file is a separate download,
 * fetched once while online and kept by the service worker, so it is there without internet later.
 */
import dictUrl from "./data/en-fa.json?url";

type Dict = Record<string, string>;
let loading: Promise<Dict | null> | null = null;

export function loadDictionary(): Promise<Dict | null> {
  if (!loading) {
    loading = fetch(dictUrl)
      .then((r) => (r.ok ? (r.json() as Promise<Dict>) : null))
      .catch(() => null)
      .then((d) => {
        if (!d) loading = null; // try again next time
        return d;
      });
  }
  return loading;
}

/** Quietly download the dictionary soon after the app opens, so it is ready for offline use. */
export function prefetchDictionary() {
  const run = () => void loadDictionary();
  if ("requestIdleCallback" in window) (window as any).requestIdleCallback(run, { timeout: 8000 });
  else setTimeout(run, 3000);
}

const IRREGULAR: Record<string, string> = {
  am: "be", is: "be", are: "be", was: "be", were: "be", been: "be", being: "be",
  has: "have", had: "have", having: "have", does: "do", did: "do", done: "do", doing: "do",
  went: "go", gone: "go", goes: "go", going: "go", said: "say", says: "say", got: "get", gotten: "get",
  made: "make", knew: "know", known: "know", thought: "think", took: "take", taken: "take",
  saw: "see", seen: "see", came: "come", gave: "give", given: "give", found: "find", told: "tell",
  felt: "feel", left: "leave", kept: "keep", began: "begin", begun: "begin", ran: "run", wrote: "write",
  written: "write", sang: "sing", sung: "sing", spoke: "speak", spoken: "speak", broke: "break",
  broken: "break", chose: "choose", chosen: "choose", fell: "fall", fallen: "fall", forgot: "forget",
  forgotten: "forget", heard: "hear", held: "hold", lost: "lose", met: "meet", paid: "pay", sat: "sit",
  slept: "sleep", stood: "stand", taught: "teach", understood: "understand", won: "win", wore: "wear",
  worn: "wear", bought: "buy", brought: "bring", built: "build", caught: "catch", drove: "drive",
  driven: "drive", ate: "eat", eaten: "eat", flew: "fly", flown: "fly", grew: "grow", grown: "grow",
  hid: "hide", hidden: "hide", lay: "lie", led: "lead", read: "read", rode: "ride", ridden: "ride",
  rose: "rise", risen: "rise", sold: "sell", sent: "send", shook: "shake", shot: "shoot", swam: "swim",
  threw: "throw", thrown: "throw", woke: "wake", men: "man", women: "woman", children: "child",
  people: "person", feet: "foot", teeth: "tooth", mice: "mouse", better: "good", best: "good",
  worse: "bad", worst: "bad", my: "i", me: "i", mine: "i", our: "we", us: "we", your: "you",
  his: "he", him: "he", her: "she", them: "they", their: "they",
};

/** Likely base forms of an English word: "running" -> run, "babies" -> baby, "loved" -> love. */
function candidates(w: string): string[] {
  const out: string[] = [];
  // a plain plural ("stars") reads better from its singular entry ("star") than from a rare plural entry
  if (w.length > 4 && w.endsWith("s") && !/(ss|us|is)$/.test(w)) {
    if (w.endsWith("ies")) out.push(w.slice(0, -3) + "y");
    out.push(w.slice(0, -1));
    if (w.endsWith("es")) out.push(w.slice(0, -2));
  }
  out.push(w);
  const irr = IRREGULAR[w];
  if (irr) out.push(irr);
  const add = (s: string) => s.length > 1 && out.push(s);
  if (w.endsWith("ies")) add(w.slice(0, -3) + "y");
  if (w.endsWith("es")) add(w.slice(0, -2));
  if (w.endsWith("s")) add(w.slice(0, -1));
  if (w.endsWith("ied")) add(w.slice(0, -3) + "y");
  if (w.endsWith("ed")) { add(w.slice(0, -2)); add(w.slice(0, -1)); if (/(.)\1ed$/.test(w)) add(w.slice(0, -3)); }
  if (w.endsWith("ing")) { add(w.slice(0, -3)); add(w.slice(0, -3) + "e"); if (/(.)\1ing$/.test(w)) add(w.slice(0, -4)); }
  if (w.endsWith("ly")) add(w.slice(0, -2));
  if (w.endsWith("er")) { add(w.slice(0, -2)); add(w.slice(0, -1)); }
  if (w.endsWith("est")) { add(w.slice(0, -3)); add(w.slice(0, -2)); }
  if (w.endsWith("n't")) add(w.slice(0, -3));
  if (w.endsWith("'s")) add(w.slice(0, -2));
  return out;
}

/** Meanings of a word from the offline dictionary (Persian), or null. */
export async function lookupOffline(word: string, lang: string): Promise<string | null> {
  if (lang !== "fa") return null; // only English -> Persian is bundled
  const d = await loadDictionary();
  if (!d) return null;
  const w = word.trim().toLowerCase().replace(/[“”"]/g, "").replace(/’/g, "'");
  for (const c of candidates(w)) {
    const hit = d[c];
    if (hit) return hit.split("|").join("، ");
  }
  return null;
}
