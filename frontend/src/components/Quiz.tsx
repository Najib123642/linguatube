import { useState, useMemo, useEffect } from "react";
import { useBookmarks } from "../contexts/BookmarkContext";
import { useI18n } from "../contexts/I18nContext";
import type { QuizQuestion } from "../types";

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const MIN_BOOKMARKS = 4;
const MAX_QUESTIONS = 10;

/**
 * Shuffle an array using Fisher-Yates algorithm.
 */
function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateQuestions(
  bookmarks: { word: string; translation: string; targetLang: string }[],
): QuizQuestion[] {
  const shuffled = shuffle(bookmarks);
  const count = Math.min(shuffled.length, MAX_QUESTIONS);
  const questions: QuizQuestion[] = [];

  for (let i = 0; i < count; i++) {
    const correct = shuffled[i];
    const otherWords = bookmarks
      .filter((b) => b.word !== correct.word)
      .map((b) => b.word);
    const wrongOptions = shuffle(otherWords).slice(0, 3);
    const options = shuffle([correct.word, ...wrongOptions]);

    questions.push({
      word: correct.translation,
      correctAnswer: correct.word,
      options,
      targetLang: correct.targetLang,
    });
  }

  return questions;
}

function getStars(score: number, total: number): string {
  const ratio = total > 0 ? score / total : 0;
  if (ratio >= 0.8) return "\u2605\u2605\u2605";
  if (ratio >= 0.6) return "\u2605\u2605\u2606";
  return "\u2605\u2606\u2606";
}

const RTL_LANGS = new Set(["fa", "ar"]);

export default function Quiz({ isOpen, onClose }: Props) {
  const { bookmarks } = useBookmarks();
  const { t } = useI18n();

  const [currentIndex, setCurrentIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [quizFinished, setQuizFinished] = useState(false);
  const [quizKey, setQuizKey] = useState(0);

  const questions = useMemo(
    () => generateQuestions(bookmarks),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookmarks, quizKey],
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  if (bookmarks.length < MIN_BOOKMARKS) {
    return (
      <div className="quiz-screen" role="dialog" aria-label={t.quizTitle}>
        <div className="quiz-screen__card">
          <div className="quiz-screen__header">
            <span className="quiz-screen__progress-text">{t.quizTitle}</span>
            <button
              className="quiz-screen__close"
              onClick={onClose}
              aria-label="Close"
            >
              {"\u2715"}
            </button>
          </div>
          <div className="quiz-screen__min-msg">
            <p>{t.quizEmpty}</p>
            <p style={{ fontSize: 13, opacity: 0.7, marginTop: 8 }}>
              {t.needBookmarks} {t.youHave} {bookmarks.length}.
            </p>
            <button
              className="quiz-screen__btn quiz-screen__btn--filled"
              onClick={onClose}
            >
              {t.goToVideo}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentQuestion = questions[currentIndex];

  const handleSelect = (answer: string) => {
    if (showResult) return;
    setSelectedAnswer(answer);
    setShowResult(true);
    if (answer === currentQuestion.correctAnswer) {
      setScore((s) => s + 1);
    }
  };

  const handleNext = () => {
    if (currentIndex + 1 >= questions.length) {
      setQuizFinished(true);
    } else {
      setCurrentIndex((i) => i + 1);
      setSelectedAnswer(null);
      setShowResult(false);
    }
  };

  const handleRetry = () => {
    setCurrentIndex(0);
    setScore(0);
    setSelectedAnswer(null);
    setShowResult(false);
    setQuizFinished(false);
    setQuizKey((k) => k + 1);
  };

  if (quizFinished) {
    const stars = getStars(score, questions.length);

    return (
      <div className="quiz-screen" role="dialog" aria-label={t.quizTitle}>
        <div className="quiz-screen__card">
          <div className="quiz-screen__result">
            <div style={{ fontSize: 64 }} aria-hidden="true">
              {"\uD83C\uDF89"}
            </div>
            <div className="quiz-screen__score">
              {score} / {questions.length}
            </div>
            <div className="quiz-screen__score-label">{t.correct}!</div>
            <div className="quiz-screen__stars" aria-label={`${score} out of ${questions.length} correct`}>
              {stars}
            </div>
            <div className="quiz-screen__actions">
              <button
                className="quiz-screen__btn quiz-screen__btn--outlined"
                onClick={handleRetry}
              >
                {t.retry}
              </button>
              <button
                className="quiz-screen__btn quiz-screen__btn--filled"
                onClick={onClose}
              >
                {t.backToVideo}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const progressPct = ((currentIndex + (showResult ? 1 : 0)) / questions.length) * 100;

  return (
    <div className="quiz-screen" role="dialog" aria-label={t.quizTitle}>
      <div className="quiz-screen__card">
        <div className="quiz-screen__header">
          <span className="quiz-screen__progress-text">
            {t.question} {currentIndex + 1} {t.of} {questions.length}
          </span>
          <button
            className="quiz-screen__close"
            onClick={onClose}
            aria-label="Close"
          >
            {"\u2715"}
          </button>
        </div>

        <div
          className="quiz-screen__progress-bar"
          role="progressbar"
          aria-valuenow={currentIndex + (showResult ? 1 : 0)}
          aria-valuemin={0}
          aria-valuemax={questions.length}
          aria-label={`${t.question} ${currentIndex + 1} ${t.of} ${questions.length}`}
        >
          <div
            className="quiz-screen__progress-fill"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div
          className="quiz-screen__prompt"
          style={RTL_LANGS.has(currentQuestion.targetLang)
            ? { direction: "rtl", fontFamily: "'Vazirmatn', sans-serif" }
            : undefined
          }
        >
          {currentQuestion.word}
        </div>
        <div className="quiz-screen__hint">{t.whatIsEnglish}</div>

        <div className="quiz-screen__options" role="list">
          {currentQuestion.options.map((opt) => {
            let optionClass = "quiz-screen__option";
            if (showResult) {
              if (opt === currentQuestion.correctAnswer) {
                optionClass += " quiz-screen__option--correct";
              } else if (opt === selectedAnswer) {
                optionClass += " quiz-screen__option--wrong";
              }
            } else if (opt === selectedAnswer) {
              optionClass += " quiz-screen__option--selected";
            }

            return (
              <button
                key={opt}
                className={optionClass}
                onClick={() => handleSelect(opt)}
                disabled={showResult}
                role="listitem"
              >
                <span>{opt}</span>
                {showResult &&
                  opt === currentQuestion.correctAnswer && (
                    <span className="quiz-screen__option-icon" aria-label="Correct">
                      {"\u2713"}
                    </span>
                  )}
                {showResult &&
                  opt === selectedAnswer &&
                  opt !== currentQuestion.correctAnswer && (
                    <span className="quiz-screen__option-icon" aria-label="Incorrect">
                      {"\u2717"}
                    </span>
                  )}
              </button>
            );
          })}
        </div>

        {showResult && (
          <div className="quiz-screen__feedback">
            <button
              className="quiz-screen__next-btn"
              onClick={handleNext}
            >
              {currentIndex + 1 < questions.length ? t.next : t.score}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
