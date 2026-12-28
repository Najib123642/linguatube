/** Saved words, the quiz (multiple choice and flashcards) and the way into writing practice. */
import { useEffect, useRef, useState } from "react";
import { useBookmarks } from "../contexts/BookmarkContext";
import { useProgress } from "../contexts/ProgressContext";
import { useI18n } from "../contexts/I18nContext";
import { RTL_LANGS, type Bookmark } from "../types";
import { boxOf, dueCount, review, sortByDue } from "../srs";
import { speak, ttsSupported } from "../tts";
import { formatTime } from "../utils";
import { Page, Seg, fill, useNum } from "../ui/kit";
import Icon from "../ui/Icon";

interface Props {
  videoId: string | null;
  title: string;
  hasSubs: boolean;
  titles: Record<string, string>;
  onWrite: () => void;
  onOpenAt: (videoId: string, time: number) => void;
}

type Tab = "words" | "quiz" | "write";
type Mode = "choice" | "cards";
type Dir = "toEn" | "toNative";

const MAX = 10;

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface Question {
  card: Bookmark;
  options: string[];
}

interface Round {
  questions: Question[];
  i: number;
  score: number;
  picked: string | null;
  flipped: boolean;
}

function Dots({ box, label }: { box: number; label: string }) {
  return (
    <span className="lvl" role="img" aria-label={label}>
      {[0, 1, 2, 3, 4].map((i) => <i key={i} className={i < box ? "on" : ""} />)}
    </span>
  );
}

export default function PracticeScreen({ videoId, title, hasSubs, titles, onWrite, onOpenAt }: Props) {
  const { t } = useI18n();
  const num = useNum();
  const { bookmarks, removeBookmark, exportBookmarks, setNote } = useBookmarks();
  const { markLearned, learnedWords, streak } = useProgress();
  const [tab, setTab] = useState<Tab>("words");
  const [mode, setMode] = useState<Mode>("choice");
  const [dir, setDir] = useState<Dir>("toEn");
  const [round, setRound] = useState<Round | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const answerOf = (b: Bookmark) => (dir === "toEn" ? b.word : b.translation);
  const promptOf = (b: Bookmark) => (dir === "toEn" ? b.translation : b.word);

  const start = () => {
    window.clearTimeout(timer.current);
    // words that are due come first, so every round is about what you are about to forget
    const cards = sortByDue(shuffle(bookmarks)).slice(0, MAX);
    const questions = cards.map((card) => {
      const correct = answerOf(card);
      const wrong = shuffle([...new Set(bookmarks.map(answerOf).filter((x) => x !== correct))]).slice(0, 3);
      return { card, options: shuffle([correct, ...wrong]) };
    });
    setRound({ questions: mode === "choice" ? questions.filter((q) => q.options.length > 1) : questions, i: 0, score: 0, picked: null, flipped: false });
  };

  const grade = (card: Bookmark, ok: boolean) => {
    review(card.word, ok);
    if (ok) markLearned(card.word);
  };

  const pick = (option: string) => {
    if (!round || round.picked !== null) return;
    const q = round.questions[round.i];
    const ok = option === answerOf(q.card);
    grade(q.card, ok);
    setRound({ ...round, picked: option, score: round.score + (ok ? 1 : 0) });
    timer.current = window.setTimeout(() => setRound((r) => r && { ...r, i: r.i + 1, picked: null }), ok ? 900 : 1800);
  };

  const next = (known: boolean) => {
    if (!round) return;
    grade(round.questions[round.i].card, known);
    setRound({ ...round, i: round.i + 1, flipped: false, score: round.score + (known ? 1 : 0) });
  };

  const words = (
    <>
      {bookmarks.length ? (
        <div className="card">
          <h4>{fill(t.savedCount, { n: num(bookmarks.length) })}</h4>
          {[...bookmarks].reverse().map((b) => {
            const key = `${b.videoId}:${b.word}`;
            return (
              <div className="word-row" key={key}>
                <div className="row word">
                  {ttsSupported() && (
                    <button type="button" className="rb" onClick={() => speak(b.word, 0.8)} aria-label={`${t.speakWord}: ${b.word}`}>
                      <Icon name="volume-2" size={17} />
                    </button>
                  )}
                  <span className="nm">
                    <b dir="auto">{b.word}</b>
                    {b.sentence && <small dir="auto">{b.sentence}</small>}
                  </span>
                  <span className="mean" dir="auto">
                    {b.translation}
                    <Dots box={boxOf(b.word)} label={fill(t.level, { n: num(boxOf(b.word)) })} />
                  </span>
                </div>
                <div className="word-actions">
                  <button type="button" onClick={() => onOpenAt(b.videoId, b.videoTime)}>
                    <Icon name="play" size={13} /> <bdi>{titles[b.videoId] ?? t.openVideo}</bdi> · {num(formatTime(b.videoTime))}
                  </button>
                  <button type="button" onClick={() => { setNoteFor(noteFor === key ? null : key); setDraft(b.note ?? ""); }}>{t.noteAdd}</button>
                  <button type="button" onClick={() => removeBookmark(b.word, b.videoId)} aria-label={`${t.delete}: ${b.word}`}>
                    <Icon name="trash-2" size={15} />
                  </button>
                </div>
                {noteFor === key ? (
                  <form className="field" onSubmit={(e) => { e.preventDefault(); setNote(b.word, b.videoId, draft); setNoteFor(null); }}>
                    <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t.notePlaceholder} aria-label={t.noteAdd} autoFocus dir="auto" />
                    <button type="submit" className="black">{t.libSave}</button>
                  </form>
                ) : (
                  b.note && <p className="hint" dir="auto">{b.note}</p>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card empty">{t.noBookmarks}. {t.noBookmarksHint}</div>
      )}
      {bookmarks.length > 0 && (
        <button type="button" className="soft wide" onClick={exportBookmarks}>
          <Icon name="download" size={17} /> {t.exportCsv}
        </button>
      )}
    </>
  );

  let quiz;
  if (bookmarks.length < 2) {
    quiz = <div className="card empty">{t.needBookmarks}</div>;
  } else if (!round) {
    quiz = (
      <div className="card start">
        <span className="ni"><Icon name="circle-check" size={30} /></span>
        <b>{t.quizTitle}</b>
        <p>{t.dueToday}: {num(dueCount(bookmarks.map((b) => b.word)))}</p>
        <Seg label={t.quizMode} value={mode} onChange={setMode} options={[["choice", t.modeChoice], ["cards", t.modeCards]]} />
        <Seg label={t.quizDirection} value={dir} onChange={setDir} options={[["toEn", t.dirToEn], ["toNative", t.dirToNative]]} />
        <button type="button" className="black wide" onClick={start}>{t.quizStart}</button>
      </div>
    );
  } else if (round.i >= round.questions.length) {
    quiz = (
      <div className="card start">
        <strong>{num(round.score)} {t.of} {num(round.questions.length)}</strong>
        <b>{mode === "choice" ? t.quizOver : t.knownCount}</b>
        <button type="button" className="black wide" onClick={start}>{t.retry}</button>
        <button type="button" className="soft wide" onClick={() => setRound(null)}>{t.back}</button>
      </div>
    );
  } else {
    const q = round.questions[round.i];
    const rtl = RTL_LANGS.has(q.card.targetLang);
    const promptDir = dir === "toEn" && rtl ? "rtl" : "ltr";
    const answerDir = dir === "toNative" && rtl ? "rtl" : "ltr";
    quiz = (
      <>
        <p className="count2">{t.question} {num(round.i + 1)} {t.of} {num(round.questions.length)}</p>
        {mode === "choice" ? (
          <>
            <div className="bubble q">
              <b dir={promptDir}>{promptOf(q.card)}</b>
              {dir === "toNative" && q.card.sentence && <small dir="ltr">{q.card.sentence}</small>}
            </div>
            <div className="card answers">
              {q.options.map((o) => {
                const cls = round.picked === null ? "" : o === answerOf(q.card) ? " right" : o === round.picked ? " wrong" : "";
                return (
                  <button type="button" key={o} className={`ans${cls}`} dir={answerDir} onClick={() => pick(o)}>{o}</button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <button type="button" className="bubble q flash-card" onClick={() => setRound({ ...round, flipped: !round.flipped })}>
              <b dir={round.flipped ? answerDir : promptDir}>{round.flipped ? answerOf(q.card) : promptOf(q.card)}</b>
              {round.flipped ? (
                <>
                  {q.card.sentence && <small dir="ltr">{q.card.sentence}</small>}
                  {q.card.sentenceTranslation && <small dir="auto">{q.card.sentenceTranslation}</small>}
                </>
              ) : (
                <small>{t.flipHint}</small>
              )}
            </button>
            {round.flipped && (
              <div className="two">
                <button type="button" className="soft" onClick={() => next(false)}>{t.stillLearning}</button>
                <button type="button" className="black" onClick={() => next(true)}>{t.iKnowIt}</button>
              </div>
            )}
          </>
        )}
        <button type="button" className="soft wide gap" onClick={() => setRound(null)}>{t.quizStop}</button>
      </>
    );
  }

  return (
    <Page title={t.practiceTitle} sub={`${num(learnedWords.size)} ${t.wordsLearned} · ${num(streak)} ${t.streak}`}>
      <Seg label={t.practiceTitle} value={tab} onChange={setTab} options={[["words", t.myWords], ["quiz", t.quizMe], ["write", t.writing]]} />
      {tab === "words" && words}
      {tab === "quiz" && quiz}
      {tab === "write" && (
        <div className="card start">
          <span className="ni"><Icon name="pencil" size={28} /></span>
          <b>{t.writingTitle}</b>
          <p>{t.writingHint}</p>
          {videoId && hasSubs ? (
            <button type="button" className="black wide" onClick={onWrite}>{fill(t.writingStart, { v: title })}</button>
          ) : (
            <p className="warn">{t.writingNeedsSubs}</p>
          )}
        </div>
      )}
    </Page>
  );
}
