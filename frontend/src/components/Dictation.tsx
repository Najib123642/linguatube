/** Writing practice: the video says one sentence and stops; you write what you heard. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { TranscriptItem } from "../types";
import { useI18n } from "../contexts/I18nContext";
import { cleanWord } from "../utils";
import { fill, useNum } from "../ui/kit";
import Icon from "../ui/Icon";

interface Op {
  said: string | null;
  typed: string | null;
  ok: boolean;
}

/** Line up what was typed with what was said, so one missing word does not turn the rest red. */
export function align(said: string[], typed: string[]): Op[] {
  const n = said.length;
  const m = typed.length;
  const d = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  const norm = (w: string) => cleanWord(w).toLowerCase();
  const same = (i: number, j: number) => norm(said[i - 1]) === norm(typed[j - 1]);
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j - 1] + (same(i, j) ? 0 : 1), d[i - 1][j] + 1, d[i][j - 1] + 1);
  const out: Op[] = [];
  for (let i = n, j = m; i || j; ) {
    if (i && j && d[i][j] === d[i - 1][j - 1] + (same(i, j) ? 0 : 1)) {
      out.push({ said: said[i - 1], typed: typed[j - 1], ok: same(i, j) });
      i--;
      j--;
    } else if (i && d[i][j] === d[i - 1][j] + 1) {
      out.push({ said: said[i - 1], typed: null, ok: false });
      i--;
    } else {
      out.push({ said: null, typed: typed[j - 1], ok: false });
      j--;
    }
  }
  return out.reverse();
}

interface Props {
  transcript: TranscriptItem[];
  translations: string[];
  /** Sentence to start with. */
  from: number;
  /** Play sentence `i` in the video and stop at its end. */
  onPlay: (i: number, slow: boolean) => void;
  onSaveWord: (word: string, line: number) => void;
  onEnd: () => void;
}

export default function Dictation({ transcript, translations, from, onPlay, onSaveWord, onEnd }: Props) {
  const { t } = useI18n();
  const num = useNum();
  const [i, setI] = useState(from);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<Op[] | null>(null);
  const [wrong, setWrong] = useState(0);
  const [status, setStatus] = useState<"listen" | "empty">("listen");
  const missed = useRef(new Set<string>());
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const n = transcript.length;
  const line = transcript[i];
  const passed = !!result && result.every((o) => o.ok);

  const play = useCallback((slow: boolean) => onPlay(i, slow), [onPlay, i]);

  useEffect(() => {
    setTyped("");
    setResult(null);
    setStatus("listen");
    missed.current = new Set();
    if (i < n) onPlay(i, false);
    // only a new sentence starts playing by itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const next = () => {
    window.clearTimeout(timer.current);
    setI((x) => x + 1);
  };

  const check = () => {
    if (!line || passed) return;
    const words = typed.trim().split(/\s+/).filter((w) => cleanWord(w));
    if (!words.length) {
      setStatus("empty");
      input.current?.focus();
      return;
    }
    const ops = align(line.text.split(/\s+/).filter((w) => cleanWord(w)), words);
    setResult(ops);
    for (const o of ops) {
      if (o.ok || !o.said) continue;
      const w = cleanWord(o.said).toLowerCase();
      if (!w || missed.current.has(w)) continue;
      missed.current.add(w);
      setWrong((x) => x + 1);
      onSaveWord(w, i);
    }
    if (ops.every((o) => o.ok)) timer.current = window.setTimeout(next, 1800);
    else input.current?.focus();
  };

  return (
    <>
      <div className="feed dictate-feed">
        <div className="dictate-head">
          <button type="button" className="ib" onClick={onEnd} aria-label={t.writingEnd}><Icon name="x" /></button>
          <b>{t.writingTitle}</b>
          <span className="count">{i < n ? `${num(i + 1)} ${t.of} ${num(n)}` : ""}</span>
        </div>
        {i >= n ? (
          <div className="card start">
            <strong>{fill(t.writingDone, { n: num(n) })}</strong>
            <p>{wrong ? fill(t.writingWrong, { n: num(wrong) }) : t.writingPerfect}</p>
            <button type="button" className="black wide" onClick={() => { setWrong(0); setI(0); }}>{t.retry}</button>
            <button type="button" className="soft wide" onClick={onEnd}>{t.writingEnd}</button>
          </div>
        ) : (
          <>
            <p className="hint center" role="status">
              {status === "empty" ? t.writingEmpty : passed ? t.writingRight : result ? t.writingFix : t.writingListen}
            </p>
            {result && (
              <div className="res" aria-live="polite">
                {result.map((o, k) => (
                  <span key={k} className={o.ok ? "w-ok" : o.said === null ? "w-extra" : "w-bad"} style={{ ["--i" as string]: k }}>
                    <em>{o.ok || o.said === null ? "" : o.said}</em>
                    <u>{o.typed ?? "____"}</u>
                  </span>
                ))}
              </div>
            )}
            {passed && translations[i] && <p className="meaning" dir="auto">{translations[i]}</p>}
            <div className="skip">
              <button type="button" className="soft" onClick={next}>{t.writingSkip}</button>
            </div>
          </>
        )}
      </div>
      {i < n && (
        <form className="bar type" onSubmit={(e) => { e.preventDefault(); check(); }}>
          <button type="button" className="rb" onClick={() => play(false)} aria-label={t.writingReplay}><Icon name="volume-2" size={19} /></button>
          <input
            ref={input}
            dir="auto"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={t.writingType}
            aria-label={t.writingType}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button type="button" className="rb" onClick={() => play(true)} aria-label={t.writingSlow}><Icon name="turtle" size={19} /></button>
          <button type="submit" className="go" aria-label={t.writingCheck}><Icon name="arrow-up" size={20} weight={2.4} /></button>
        </form>
      )}
    </>
  );
}
