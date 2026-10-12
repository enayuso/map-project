import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { I18nManager } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRemoteConfig } from '../remoteConfig/RemoteConfigContext';
import {
  resolveLanguage,
  setActiveLanguage,
  translate,
  type Language,
  type LanguagePreference,
} from './translate';

const PREF_KEY = 'belizemap:language';

type I18nValue = {
  t: (text: string, vars?: Record<string, string | number>) => string;
  lang: Language;
  preference: LanguagePreference;
  /** Cycles Auto → English → Español → Auto (one More-menu row, like Appearance). */
  cyclePreference: () => void;
  /** Sets the preference directly (first-run language choice). */
  setPreference: (pref: LanguagePreference) => void;
};

const I18nContext = createContext<I18nValue>({
  t: (text, vars) => translate(text, vars, 'en'),
  lang: 'en',
  preference: 'auto',
  cyclePreference: () => {},
  setPreference: () => {},
});

const ORDER: LanguagePreference[] = ['auto', 'en', 'es'];

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const { defaultLanguage } = useRemoteConfig();
  const [preference, setPreference] = useState<LanguagePreference>('auto');
  const deviceLocale = I18nManager.getConstants().localeIdentifier;

  useEffect(() => {
    AsyncStorage.getItem(PREF_KEY)
      .then(v => {
        if (v === 'en' || v === 'es' || v === 'auto') setPreference(v);
      })
      .catch(() => {});
  }, []);

  const lang = resolveLanguage(preference, defaultLanguage, deviceLocale);
  // Set synchronously during render so non-component translate() calls made
  // by children in this same render pass already see the right language.
  setActiveLanguage(lang);

  const cyclePreference = useCallback(() => {
    setPreference(prev => {
      const next = ORDER[(ORDER.indexOf(prev) + 1) % ORDER.length];
      AsyncStorage.setItem(PREF_KEY, next).catch(() => {});
      return next;
    });
  }, []);

  const choosePreference = useCallback((pref: LanguagePreference) => {
    setPreference(pref);
    AsyncStorage.setItem(PREF_KEY, pref).catch(() => {});
  }, []);

  const value = useMemo<I18nValue>(
    () => ({ t: (text, vars) => translate(text, vars, lang), lang, preference, cyclePreference, setPreference: choosePreference }),
    [lang, preference, cyclePreference, choosePreference],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}
