import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import ar from './ar.json';
import { STORAGE_KEYS } from '../config/brand';
import { Language } from '../types';

const LANG_KEY = STORAGE_KEYS.lang;

type Dictionary = typeof ar;

let loadedEn: Dictionary | null = null;
let enLoadPromise: Promise<Dictionary> | null = null;

function loadEnDictionary(): Promise<Dictionary> {
  if (loadedEn) return Promise.resolve(loadedEn);
  if (!enLoadPromise) {
    enLoadPromise = import('./en.json').then((mod) => {
      loadedEn = mod.default as Dictionary;
      return loadedEn;
    });
  }
  return enLoadPromise;
}

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: Dictionary;
  formatNum: (n: number) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      return saved === 'en' ? 'en' : 'ar';
    } catch {
      return 'ar';
    }
  });
  const [enDict, setEnDict] = useState<Dictionary | null>(() => loadedEn);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // ignore storage errors
    }
    if (lang === 'en' && !enDict) {
      let active = true;
      void loadEnDictionary().then((dict) => {
        if (active) setEnDict(dict);
      });
      return () => {
        active = false;
      };
    }
  }, [lang, enDict]);

  const setLang = useCallback((next: Language) => {
    if (next === 'en' && !loadedEn) {
      void loadEnDictionary().then((dict) => {
        setEnDict(dict);
        setLangState('en');
      });
      return;
    }
    setLangState(next);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      t: lang === 'en' && enDict ? enDict : ar,
      formatNum: (n: number) => n.toLocaleString('en-US'),
    }),
    [lang, setLang, enDict]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useT(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useT must be used inside I18nProvider');
  return ctx;
}
