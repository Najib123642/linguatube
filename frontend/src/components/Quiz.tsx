import { useState, useMemo, useEffect } from "react";
import { useBookmarks } from "../contexts/BookmarkContext";
import { useProgress } from "../contexts/ProgressContext";
import { useI18n } from "../contexts/I18nContext";
import { RTL_LANGS, type Bookmark } from "../types";
import { review, sortByDue, dueCount } from "../srs";

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const MIN_BOOKMARKS = 2;
const MAX_QUESTIONS = 10;
const MAX_CARDS = 20;

type Mode = "choice" | "cards";
type Dir = "toEn" | "toNative";

interface Q {
  prompt: string;
  promptRtl: boolean;
  correct: string;
  options: string[];
  optionsRtl: boolean;
  learnWord: string;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateQuestions(bookmarks: Bookmark[], dir: Dir): Q[] {
  const out: Q[] = [];
  for (const b of shuffle(bookmarks)) {
    if (out.length >= MAX_QUESTIONS) break;
    const rtl = RTL_LANGS.has(b.targetLang);
    const correct = dir === "toEn" ? b.word : b.translation;
    const pool = bookmarks
      .filter((x) => x !== b && (dir === "toEn" ? x.word : x.translation) !== correct)
      .map((x) => (dir === "toEn" ? x.word : x.translation));
    const wrong = shuffle([...new Set(pool)]).slice(0, 3);
    if (wrong.length === 0) continue;
    out.push({
      prompt: dir === "toEn" ? b.translation : b.word,
      promptRtl: dir === "toEn" && rtl,
      correct,
      options: shuffle([correct, ...wrong]),
      optionsRtl: dir === "toNative" && rtl,
      learnWord: b.word,
    });
  }
  return out;
}

function getStars(score: number, total: number): string {
  const ratio = total > 0 ? score / total : 0;
  if (ratio >= 0.8) return "★★★";
  if (ratio >= 0.6) return "★★☆";
  return "★☆☆";
}

const RTL_STYLE = { direction: "rtl" as const, fontFamily: "'Vazirmatn', sans-serif" };

export default function Quiz({ isOpen, onClose }: Props) {
  const { bookmarks } = useBookmarks();
  const { markLearned } = useProgress();
  const { t } = useI18n();

  const [mode, setMode] = useState<Mode>("choice");
  const [dir, setDir] = useState<Dir>("toEn");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [quizFinished, setQuizFinished] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [quizKey, setQuizKey] = useState(0);

  const questions = useMemo(
    () => generateQuestions(bookmarks, dir),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookmarks, quizKey, dir],
  );
  const cards = useMemo(
    // words that are due for review come first, so each session targets what you are about to forget
    () => sortByDue(shuffle(bookmarks)).slice(0, MAX_CARDS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookmarks, quizKey],
  );
  const total = mode === "choice" ? questions.length : cards.length;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const reset = () => {
    setCurrentIndex(0);
    setScore(0);
    setSelectedAnswer(null);
    setShowResult(false);
    setQuizFinished(false);
    setFlipped(false);
    setQuizKey((k) => k + 1);
  };
  const changeMode = (m: Mode) => { setMode(m); reset(); };
  const changeDir = (d: Dir) => { setDir(d); reset(); };

  const shell = (children: React.ReactNode, header?: React.ReactNode) => (
    <div className="quiz-screen" role="dialog" aria-label={t.quizTitle}>
      <div className="quiz-screen__card">
        <div className="quiz-screen__header">
          <span className="quiz-screen__progress-text">{header ?? t.quizTitle}</span>
          <button className="quiz-screen__close" onClick={onClose} aria-label="Close">{"✕"}</button>
        </div>
        {children}
      </div>
    </div>
  );

  if (bookmarks.length < MIN_BOOKMARKS) {
    return shell(
      <div className="quiz-screen__min-msg">
        <p>{t.quizEmpty}</p>
        <p style={{ fontSize: 13, opacity: 0.7, marginTop: 8 }}>
          {t.needBookmarks} {t.youHave} {bookmarks.length}.
        </p>
        <button className="quiz-screen__btn quiz-screen__btn--filled" onClick={onClose}>{t.goToVideo}</button>
      </div>,
    );
  }

  const due = dueCount(bookmarks.map((x) => x.word));
  const options = (
    <div className="quiz-screen__chips">
      <div className="quiz-screen__due" aria-live="polite">{t.dueToday}: {due}</div>
      <div className="quiz-screen__chiprow" role="radiogroup" aria-label={t.quizMode}>
        {(["choice", "cards"] as const).map((m) => (
          <button key={m} role="radio" aria-checked={mode === m}
            className={`transcript-helper__chip${mode === m ? " transcript-helper__chip--on" : ""}`}
            onClick={() => changeMode(m)}>
            {m === "choice" ? t.modeChoice : t.modeCards}
          </button>
        ))}
      </div>
      <div className="quiz-screen__chiprow" role="radiogroup" aria-label={t.quizDirection}>
        {(["toEn", "toNative"] as const).map((d) => (
          <button key={d} role="radio" aria-checked={dir === d}
            className={`transcript-helper__chip${dir === d ? " transcript-helper__chip--on" : ""}`}
            onClick={() => changeDir(d)}>
            {d === "toEn" ? t.dirToEn : t.dirToNative}
          </button>
        ))}
      </div>
    </div>
  );

  const finished = (
    <div className="quiz-screen__result">
      <div style={{ fontSize: 64 }} aria-hidden="true">{"🎉"}</div>
      <div className="quiz-screen__score">{score} / {total}</div>
      <div className="quiz-screen__score-label">{mode === "choice" ? `${t.correct}!` : t.knownCount}</div>
      <div className="quiz-screen__stars" aria-label={`${score} / ${total}`}>{getStars(score, total)}</div>
      <div className="quiz-screen__actions">
        <button className="quiz-screen__btn quiz-screen__btn--outlined" onClick={reset}>{t.retry}</button>
        <button className="quiz-screen__btn quiz-screen__btn--filled" onClick={onClose}>{t.backToVideo}</button>
      </div>
    </div>
  );

  if (total === 0) {
    return shell(<>{options}<div className="quiz-screen__min-msg"><p>{t.quizEmpty}</p></div></>);
  }
  if (quizFinished) return shell(finished);

  const header = `${t.question} ${currentIndex + 1} ${t.of} ${total}`;
  const progressPct = ((currentIndex + (showResult || (mode === "cards" && flipped) ? 1 : 0)) / total) * 100;
  const bar = (
    <div className="quiz-screen__progress-bar" role="progressbar" aria-valuenow={currentIndex} aria-valuemin={0} aria-valuemax={total}>
      <div className="quiz-screen__progress-fill" style={{ width: `${progressPct}%` }} />
    </div>
  );

  /* ── flashcards ── */
  if (mode === "cards") {
    const b = cards[currentIndex];
    const rtl = RTL_LANGS.has(b.targetLang);
    const front = dir === "toEn" ? b.translation : b.word;
    const back = dir === "toEn" ? b.word : b.translation;
    const frontRtl = dir === "toEn" && rtl;
    const backRtl = dir === "toNative" && rtl;
    const next = (known: boolean) => {
      review(b.word, known);
      if (known) { markLearned(b.word); setScore((s) => s + 1); }
      setFlipped(false);
      if (currentIndex + 1 >= total) setQuizFinished(true);
      else setCurrentIndex((i) => i + 1);
    };
    return shell(
      <>
        {options}
        {bar}
        <button className={`flashcard${flipped ? " flashcard--back" : ""}`} onClick={() => setFlipped((f) => !f)}
          aria-label={flipped ? back : t.flipHint}>
          {!flipped ? (
            <>
              <div className="flashcard__main" style={frontRtl ? RTL_STYLE : undefined}>{front}</div>
              <div className="flashcard__hint">{t.flipHint}</div>
            </>
          ) : (
            <>
              <div className="flashcard__main" style={backRtl ? RTL_STYLE : undefined}>{back}</div>
              {b.sentence && <div className="flashcard__sentence" dir="ltr">{b.sentence}</div>}
              {b.sentenceTranslation && (
                <div className="flashcard__sentence flashcard__sentence--tr" dir="auto">{b.sentenceTranslation}</div>
              )}
            </>
          )}
        </button>
        {flipped && (
          <div className="quiz-screen__actions">
            <button className="quiz-screen__btn quiz-screen__btn--outlined" onClick={() => next(false)}>{t.stillLearning}</button>
            <button className="quiz-screen__btn quiz-screen__btn--filled" onClick={() => next(true)}>{t.iKnowIt}</button>
          </div>
        )}
      </>,
      header,
    );
  }

  /* ── multiple choice ── */
  const q = questions[currentIndex];
  const handleSelect = (answer: string) => {
    if (showResult) return;
    setSelectedAnswer(answer);
    setShowResult(true);
    review(q.learnWord, answer === q.correct);
    if (answer === q.correct) {
      setScore((s) => s + 1);
      markLearned(q.learnWord);
    }
  };
  const handleNext = () => {
    if (currentIndex + 1 >= total) setQuizFinished(true);
    else {
      setCurrentIndex((i) => i + 1);
      setSelectedAnswer(null);
      setShowResult(false);
    }
  };

  return shell(
    <>
      {options}
      {bar}
      <div className="quiz-screen__prompt" style={q.promptRtl ? RTL_STYLE : undefined}>{q.prompt}</div>
      <div className="quiz-screen__hint">{dir === "toEn" ? t.whatIsEnglish : t.whatMeans}</div>

      <div className="quiz-screen__options" role="list">
        {q.options.map((opt) => {
          let cls = "quiz-screen__option";
          if (showResult) {
            if (opt === q.correct) cls += " quiz-screen__option--correct";
            else if (opt === selectedAnswer) cls += " quiz-screen__option--wrong";
          } else if (opt === selectedAnswer) cls += " quiz-screen__option--selected";
          return (
            <button key={opt} className={cls} onClick={() => handleSelect(opt)} disabled={showResult} role="listitem"
              style={q.optionsRtl ? RTL_STYLE : undefined}>
              <span>{opt}</span>
              {showResult && opt === q.correct && <span className="quiz-screen__option-icon" aria-label="Correct">{"✓"}</span>}
              {showResult && opt === selectedAnswer && opt !== q.correct && (
                <span className="quiz-screen__option-icon" aria-label="Incorrect">{"✗"}</span>
              )}
            </button>
          );
        })}
      </div>

      {showResult && (
        <div className="quiz-screen__feedback">
          <button className="quiz-screen__next-btn" onClick={handleNext}>
            {currentIndex + 1 < total ? t.next : t.score}
          </button>
        </div>
      )}
    </>,
    header,
  );
}
