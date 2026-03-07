import { createContext, useContext, useState, useCallback, type ReactNode } from "react";

interface ProgressContextValue {
  learnedWords: Set<string>;
  markLearned: (word: string) => void;
  streak: number;
}

const LEARNED_KEY = "linguatube_learned_words";
const STREAK_KEY = "linguatube_streak";
const LAST_VISIT_KEY = "linguatube_last_visit";

function loadLearned(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(LEARNED_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

function computeStreak(): number {
  const lastVisit = localStorage.getItem(LAST_VISIT_KEY);
  const storedStreak = parseInt(localStorage.getItem(STREAK_KEY) || "0", 10);
  const today = new Date().toDateString();

  if (!lastVisit) {
    localStorage.setItem(LAST_VISIT_KEY, today);
    localStorage.setItem(STREAK_KEY, "1");
    return 1;
  }

  if (lastVisit === today) return storedStreak;

  const lastDate = new Date(lastVisit);
  const todayDate = new Date(today);
  const diffDays = Math.round((todayDate.getTime() - lastDate.getTime()) / 86400000);

  let newStreak: number;
  if (diffDays === 1) {
    newStreak = storedStreak + 1;
  } else {
    newStreak = 1;
  }

  localStorage.setItem(LAST_VISIT_KEY, today);
  localStorage.setItem(STREAK_KEY, String(newStreak));
  return newStreak;
}

const ProgressContext = createContext<ProgressContextValue>({
  learnedWords: new Set(),
  markLearned: () => {},
  streak: 0,
});

export function ProgressProvider({ children }: { children: ReactNode }) {
  const [learnedWords, setLearnedWords] = useState<Set<string>>(loadLearned);
  const [streak] = useState(computeStreak);

  const markLearned = useCallback((word: string) => {
    setLearnedWords((prev) => {
      if (prev.has(word.toLowerCase())) return prev;
      const next = new Set(prev);
      next.add(word.toLowerCase());
      localStorage.setItem(LEARNED_KEY, JSON.stringify([...next]));
      return next;
    });
  }, []);

  return (
    <ProgressContext.Provider value={{ learnedWords, markLearned, streak }}>
      {children}
    </ProgressContext.Provider>
  );
}

export const useProgress = () => useContext(ProgressContext);
