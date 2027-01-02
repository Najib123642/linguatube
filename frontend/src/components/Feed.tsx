/**
 * The subtitles under the video: no boxes, the current line large and dark, the spoken word green.
 * Four looks: simple (a scrolling list), big (one word at a time), ring and dust.
 */
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { TranscriptItem } from "../types";
import type { SubStyle } from "../storage";
import { cleanWord, splitWords, unspaced } from "../utils";
import { tone, toneOrder } from "../languages";
import { useI18n } from "../contexts/I18nContext";
import Icon from "../ui/Icon";

export interface WordTap {
  word: string;
  line: number;
  index: number;
}

export function Words({ text, line, active, saved }: { text: string; line: number; active: number; saved?: Set<string> }) {
  return (
    <>
      {splitWords(text).map((w, i) => {
        const key = cleanWord(w);
        const cls = ["w", i === active ? "hl" : "", i < active ? "done" : "", saved?.has(key.toLowerCase()) ? "kept" : ""].filter(Boolean).join(" ");
        return (
          <span key={i}>
            <button type="button" className={cls} data-word={key} data-line={line} data-index={i} style={{ ["--i" as string]: i }}>
              {w}
            </button>
            {unspaced(w) ? "" : " "}
          </span>
        );
      })}
    </>
  );
}

interface LineProps {
  index: number;
  text: string;
  translation?: string;
  cur: boolean;
  active: number;
  saved?: Set<string>;
  /** Colour class when the video has more than one language. */
  color: string;
  /** Just written down: which one of its batch, for the entrance one after another. */
  fresh?: number;
}

const SubLine = memo(function SubLine({ index, text, translation, cur, active, saved, color, fresh }: LineProps) {
  return (
    <div
      className={`ln${cur ? " cur" : ""}${color}${fresh !== undefined ? " fresh" : ""}`}
      data-ln={index}
      aria-current={cur ? "true" : undefined}
      style={fresh !== undefined ? { animationDelay: `${Math.min(fresh, 8) * 130}ms` } : undefined}
    >
      <div className="en" dir="auto">
        <Words text={text} line={index} active={cur ? active : -1} saved={saved} />
      </div>
      {translation && <div className="tr" dir="auto">{translation}</div>}
    </div>
  );
});

/** "Still writing": a small moving wave under the newest line. */
export function Listening() {
  const { t } = useI18n();
  return (
    <div className="listening" role="status">
      <span className="wave" aria-hidden="true">
        <i /><i /><i /><i /><i />
      </span>
      {t.listening}
    </div>
  );
}

interface Props {
  transcript: TranscriptItem[];
  translations: string[];
  showTranslation: boolean;
  /** Line being spoken (or the last one spoken), -1 before the first. */
  current: number;
  /** Word being spoken inside it. */
  word: number;
  style: SubStyle;
  saved: Set<string>;
  query: string;
  onWord: (tap: WordTap) => void;
  onLine: (index: number) => void;
  onFullText: () => void;
  /** Progress or "continue" line above the text. */
  status?: ReactNode;
  /** Subtitles are being written right now. */
  live?: boolean;
  playing?: boolean;
}

export default function Feed({ transcript, translations, showTranslation, current, word, style, saved, query, onWord, onLine, onFullText, status, live, playing }: Props) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [lost, setLost] = useState(false);
  const [all, setAll] = useState(false);
  const q = query.trim().toLowerCase();
  // while the text is being written and the video rests, every line shows as it arrives
  const list = style === "simple" || all || !!q || (!!live && !playing);
  const order = toneOrder(transcript);
  const [batch, setBatch] = useState({ count: transcript.length, from: Infinity });
  if (batch.count !== transcript.length) setBatch({ count: transcript.length, from: live && transcript.length > batch.count ? batch.count : Infinity });

  // the video rests: go along with the newest lines
  useEffect(() => {
    if (!live || playing || !follow.current || q) return;
    const first = box.current?.querySelector<HTMLElement>(`[data-ln="${batch.from}"]`);
    if (first) box.current?.scrollTo({ top: Math.max(0, first.offsetTop - box.current.clientHeight * 0.3), behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch.from]);

  useEffect(() => setAll(false), [style]);

  const curEl = () => box.current?.querySelector<HTMLElement>(`[data-ln="${Math.max(0, current)}"]`);

  const scrollToCurrent = useCallback((smooth: boolean) => {
    const feed = box.current;
    const el = curEl();
    if (feed && el) feed.scrollTo({ top: Math.max(0, el.offsetTop - feed.clientHeight * 0.24), behavior: smooth ? "smooth" : "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const check = () => {
    const feed = box.current;
    const el = curEl();
    setLost(!!(list && !follow.current && feed && el && (el.offsetTop + el.offsetHeight < feed.scrollTop + 10 || el.offsetTop > feed.scrollTop + feed.clientHeight - 30)));
  };

  useEffect(() => {
    if (list && follow.current && !q && !(live && !playing)) scrollToCurrent(true);
    else check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, list, transcript.length]);

  const browse = () => {
    follow.current = false;
  };

  const tap = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const w = target.closest<HTMLElement>("[data-word]");
    if (w) {
      if (w.dataset.word) onWord({ word: w.dataset.word, line: Number(w.dataset.line), index: Number(w.dataset.index) });
      return;
    }
    const ln = target.closest<HTMLElement>("[data-ln]");
    if (ln) {
      follow.current = true;
      onLine(Number(ln.dataset.ln));
    }
  };

  const tr = (i: number) => (showTranslation ? translations[i] : undefined);
  const shown = Math.max(0, current);
  const line = transcript[shown];
  const words = line ? splitWords(line.text) : [];

  let body: ReactNode = null;
  if (list) {
    const items = transcript.map((item, i) =>
      q && !item.text.toLowerCase().includes(q) && !(translations[i] || "").toLowerCase().includes(q) ? null : (
        <SubLine key={i} index={i} text={item.text} translation={tr(i)} cur={i === current} active={i === current ? word : -1} saved={saved} color={tone(order, item.lang)} fresh={i >= batch.from ? i - batch.from : undefined} />
      ),
    );
    body = (
      <>
        {items}
        {q && items.every((x) => x === null) && <p className="empty">{t.noMatches}</p>}
      </>
    );
  } else if (line && style === "ring") {
    body = (
      <div className="stage ring">
        {transcript.map((item, i) => {
          const d = i - shown;
          if (Math.abs(d) > 3) return null;
          return (
            <div
              key={i}
              data-ln={i}
              className={`ri${d === 0 ? " cur" : ""}${tone(order, item.lang)}`}
              style={{
                transform: `translateY(calc(-50% + ${d * 92}px)) rotateX(${-d * 34}deg) scale(${1 - Math.min(2, Math.abs(d)) * 0.09})`,
                opacity: Math.abs(d) > 2 ? 0 : 1 - Math.abs(d) * 0.4,
              }}
            >
              <div className="en" dir="auto">
                <Words text={item.text} line={i} active={d === 0 ? word : -1} saved={saved} />
              </div>
              {tr(i) && <div className="tr" dir="auto">{tr(i)}</div>}
            </div>
          );
        })}
      </div>
    );
  } else if (line) {
    body = (
      <div className={`stage ${style}`}>
        {style === "big" && (
          <div className="one" dir="auto" key={`${shown}-${word}`}>
            {words[Math.max(0, Math.min(words.length - 1, word))]}
          </div>
        )}
        {/* a new key per line replays the entrance */}
        <div className={`ln cur${tone(order, line.lang)}`} data-ln={shown} key={shown}>
          <div className="en" dir="auto">
            <Words text={line.text} line={shown} active={word} saved={saved} />
          </div>
          {tr(shown) && <div className="tr" dir="auto">{tr(shown)}</div>}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="feed" ref={box} onClick={tap} onWheel={browse} onTouchMove={browse} onScroll={check}>
        {status}
        {!q && (
          <button type="button" className="step" onClick={(e) => { e.stopPropagation(); if (style !== "simple") setAll((v) => !v); else onFullText(); }}>
            <Icon name="text-quote" size={18} />
            <span>{style !== "simple" && all ? t.back : t.fullText}</span>
            <Icon name="chevron-right" size={14} weight={2.2} />
          </button>
        )}
        {body}
        {live && !q && <Listening />}
      </div>
      <button
        type="button"
        className={`jump${lost ? " on" : ""}`}
        aria-label={t.jumpCurrent}
        tabIndex={lost ? 0 : -1}
        onClick={() => {
          follow.current = true;
          setLost(false);
          scrollToCurrent(true);
        }}
      >
        <Icon name="arrow-down" size={20} />
      </button>
    </>
  );
}
