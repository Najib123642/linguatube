/** Spaced repetition (Leitner boxes). Stored in one key so backup/restore covers it. */
const KEY = "linguatube_srs";
const DAY = 86_400_000;
// Days to wait after a correct answer, by box (box 0 = new/forgotten).
const INTERVALS = [0, 1, 3, 7, 14, 30];

interface Card { box: number; due: number }
type Store = Record<string, Card>;

function load(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

const norm = (w: string) => w.trim().toLowerCase();

export function isDue(word: string, now = Date.now()): boolean {
  const c = load()[norm(word)];
  return !c || c.due <= now; // never reviewed = due
}

export function dueCount(words: string[], now = Date.now()): number {
  const s = load();
  const seen = new Set<string>();
  let n = 0;
  for (const w of words) {
    const k = norm(w);
    if (seen.has(k)) continue;
    seen.add(k);
    const c = s[k];
    if (!c || c.due <= now) n++;
  }
  return n;
}

/** Record one answer: correct moves the word up a box, wrong sends it back to box 0. */
export function review(word: string, correct: boolean, now = Date.now()) {
  const s = load();
  const k = norm(word);
  const box = correct ? Math.min((s[k]?.box ?? 0) + 1, INTERVALS.length - 1) : 0;
  s[k] = { box, due: now + (correct ? INTERVALS[box] * DAY : 10 * 60_000) };
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full */ }
}

/** How well a word is known: 0 (new or forgotten) to 5. */
export const boxOf = (word: string): number => load()[norm(word)]?.box ?? 0;

/** Due words first (oldest due first), then the rest soonest-due first. */
export function sortByDue<T extends { word: string }>(items: T[], now = Date.now()): T[] {
  const s = load();
  const dueAt = (w: string) => s[norm(w)]?.due ?? 0;
  return [...items].sort((a, b) => {
    const da = dueAt(a.word) <= now, db = dueAt(b.word) <= now;
    if (da !== db) return da ? -1 : 1;
    return dueAt(a.word) - dueAt(b.word);
  });
}
