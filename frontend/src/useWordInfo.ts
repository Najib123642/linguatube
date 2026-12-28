/** Meaning of a tapped word: translation, English definition and the translated sentence. */
import { useEffect, useState } from "react";
import { fetchDefinition, translateSentence, translateWord, type Definition } from "./api";
import type { TranslationResult } from "./types";

export function useWordInfo(word: string, sentence: string, known: string | undefined, targetLang: string, sourceLang: string) {
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [wordError, setWordError] = useState(false);
  const [sentTr, setSentTr] = useState<string | undefined>(known);
  const [sentError, setSentError] = useState(false);
  const [defs, setDefs] = useState<Definition[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setWordError(false);
    if (!word) return;
    translateWord(word, targetLang, sourceLang)
      .then((r) => !cancelled && setResult(r))
      .catch(() => !cancelled && setWordError(true));
    return () => {
      cancelled = true;
    };
  }, [word, targetLang, sourceLang]);

  useEffect(() => {
    let cancelled = false;
    setDefs(null);
    if (sourceLang === "en" && word.length > 1) {
      fetchDefinition(word)
        .then((d) => !cancelled && setDefs(d))
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [word, sourceLang]);

  useEffect(() => {
    let cancelled = false;
    setSentError(false);
    setSentTr(known);
    if (known || !sentence) return;
    translateSentence(sentence, targetLang)
      .then((r) => !cancelled && setSentTr(r))
      .catch(() => !cancelled && setSentError(true));
    return () => {
      cancelled = true;
    };
  }, [sentence, known, targetLang]);

  return { result, wordError, sentTr, sentError, defs };
}
