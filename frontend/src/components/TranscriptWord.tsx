import { memo } from "react";
import { useBookmarks } from "../contexts/BookmarkContext";

export interface WordClick {
  word: string;
  lineIndex: number;
  wordIndex: number;
  rect: DOMRect;
}

interface Props {
  word: string;
  isActive: boolean;
  videoId: string;
  lineIndex: number;
  wordIndex: number;
  onWordClick: (info: WordClick) => void;
}

function TranscriptWord({ word, isActive, videoId, lineIndex, wordIndex, onWordClick }: Props) {
  const { isBookmarked } = useBookmarks();
  const cleanWord = word.replace(/[^\w'-]/g, "");
  const bookmarked = isBookmarked(cleanWord, videoId);

  const open = (el: HTMLElement) => {
    if (!cleanWord) return;
    onWordClick({ word, lineIndex, wordIndex, rect: el.getBoundingClientRect() });
  };

  const classes = ["word", isActive ? "word--active" : "", bookmarked ? "word--bookmarked" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <span
        className={classes}
        onClick={(e) => {
          e.stopPropagation();
          open(e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            open(e.currentTarget);
          }
        }}
        role="button"
        tabIndex={0}
        aria-label={`Translate: ${cleanWord}`}
      >
        {word}
      </span>{" "}
    </>
  );
}

export default memo(TranscriptWord);
