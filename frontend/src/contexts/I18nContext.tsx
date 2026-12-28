import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import type { UILang } from "../types";
import en from "../i18n/en";
import fa from "../i18n/fa";

type Strings = typeof en;
interface I18nContextValue {
  lang: UILang;
  t: Strings;
  toggleLang: () => void;
  setLang: (lang: UILang) => void;
  isRtl: boolean;
}

const strings: Record<UILang, Strings> = { en, fa };
const I18nContext = createContext<I18nContextValue>({ lang: "en", t: en, toggleLang: () => {}, setLang: () => {}, isRtl: false });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<UILang>(() => {
    // the new design is Persian: switch once, after that the choice in Settings wins
    if (!localStorage.getItem("linguatube_oneui")) {
      localStorage.setItem("linguatube_oneui", "1");
      return "fa";
    }
    const saved = localStorage.getItem("linguatube_ui_lang");
    return saved === "en" ? "en" : "fa";
  });

  useEffect(() => {
    localStorage.setItem("linguatube_ui_lang", lang);
    document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  const toggleLang = () => setLang((l) => (l === "en" ? "fa" : "en"));
  const isRtl = lang === "fa";

  return (
    <I18nContext.Provider value={{ lang, t: strings[lang], toggleLang, setLang, isRtl }}>
      {children}
    </I18nContext.Provider>
  );
}

export const useI18n = () => useContext(I18nContext);
