import { useRef } from "react";
import type { TranscriptItem } from "../types";
import { findActiveSegment } from "../utils";

interface Props {
  transcript: TranscriptItem[];
  currentTime: number;
  syncOffset: number;
  translations: string[];
  showTranslation: boolean;
}

/** Big, readable current line (and its translation) right under the video. */
export default function SubtitleBar({ transcript, currentTime, syncOffset, translations, showTranslation }: Props) {
  const lastRef = useRef(-1);
  const idx = findActiveSegment(transcript, currentTime, syncOffset);
  if (idx >= 0) lastRef.current = idx;
  const shown = lastRef.current >= 0 && lastRef.current < transcript.length ? lastRef.current : -1;
  if (shown < 0) return null;

  return (
    <div className="subtitle-bar" aria-hidden="true">
      <div className="subtitle-bar__en" dir="ltr">{transcript[shown].text}</div>
      {showTranslation && translations[shown] && (
        <div className="subtitle-bar__tr" dir="auto">{translations[shown]}</div>
      )}
    </div>
  );
}
