import { createContext, useContext, useState, useCallback, type ReactNode } from "react";
import type { Bookmark } from "../types";

interface BookmarkContextValue {
  bookmarks: Bookmark[];
  addBookmark: (b: Bookmark) => void;
  removeBookmark: (word: string, videoId: string) => void;
  removeByVideo: (videoId: string) => void;
  setNote: (word: string, videoId: string, note: string) => void;
  isBookmarked: (word: string, videoId: string) => boolean;
  clearAll: () => void;
  exportBookmarks: () => void;
}

const STORAGE_KEY = "linguatube_bookmarks";

function loadBookmarks(): Bookmark[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

const BookmarkContext = createContext<BookmarkContextValue>({
  bookmarks: [],
  addBookmark: () => {},
  removeBookmark: () => {},
  removeByVideo: () => {},
  setNote: () => {},
  isBookmarked: () => false,
  clearAll: () => {},
  exportBookmarks: () => {},
});

export function BookmarkProvider({ children }: { children: ReactNode }) {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(loadBookmarks);

  const save = (bks: Bookmark[]) => {
    setBookmarks(bks);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bks));
  };

  const addBookmark = useCallback((b: Bookmark) => {
    setBookmarks((prev) => {
      if (prev.some((x) => x.word === b.word && x.videoId === b.videoId)) return prev;
      const next = [...prev, b];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const removeBookmark = useCallback((word: string, videoId: string) => {
    setBookmarks((prev) => {
      const next = prev.filter((x) => !(x.word === word && x.videoId === videoId));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const removeByVideo = useCallback((videoId: string) => {
    setBookmarks((prev) => {
      const next = prev.filter((x) => x.videoId !== videoId);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const setNote = useCallback((word: string, videoId: string, note: string) => {
    setBookmarks((prev) => {
      const next = prev.map((x) =>
        x.word === word && x.videoId === videoId ? { ...x, note: note.trim() || undefined } : x,
      );
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const isBookmarked = useCallback(
    (word: string, videoId: string) => bookmarks.some((x) => x.word === word && x.videoId === videoId),
    [bookmarks]
  );

  const clearAll = useCallback(() => save([]), []);

  const exportBookmarks = useCallback(() => {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = bookmarks.map((b) =>
      [b.word, b.translation, b.sentence, b.sentenceTranslation, b.note, b.targetLang, b.videoId, Math.round(b.videoTime), new Date(b.timestamp).toISOString().slice(0, 10)]
        .map(esc)
        .join(","),
    );
    const head = ["Word", "Translation", "Sentence", "Sentence translation", "Note", "Language", "Video", "Time (s)", "Date"].join(",");
    // BOM so Excel and Anki read Persian/Arabic text correctly
    const text = "\uFEFF" + head + "\n" + rows.join("\n");
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "linguatube-words.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, [bookmarks]);

  return (
    <BookmarkContext.Provider value={{ bookmarks, addBookmark, removeBookmark, removeByVideo, setNote, isBookmarked, clearAll, exportBookmarks }}>
      {children}
    </BookmarkContext.Provider>
  );
}

export const useBookmarks = () => useContext(BookmarkContext);
