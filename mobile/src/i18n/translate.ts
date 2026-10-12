/**
 * Tiny i18n core. The English text *is* the key: `t('Directions')` returns
 * the Spanish entry when the active language is Spanish and that entry
 * exists, otherwise the English text unchanged — so a missing translation
 * degrades to readable English, never a blank or a raw key, and nothing
 * needs a key registry. `{name}` placeholders are interpolated.
 *
 * The active language lives in module state (set by I18nProvider) so
 * non-component code (Alert text, hook error messages, label tables) can
 * call `translate()` too; components should use useI18n() so they re-render
 * when the language changes.
 */
import { ES } from './es';

export type Language = 'en' | 'es';
export type LanguagePreference = 'auto' | Language;

let activeLanguage: Language = 'en';

export function setActiveLanguage(lang: Language) {
  activeLanguage = lang;
}

export function getActiveLanguage(): Language {
  return activeLanguage;
}

export function interpolate(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m));
}

export function translate(text: string, vars?: Record<string, string | number>, lang: Language = activeLanguage): string {
  const template = lang === 'es' ? ES[text] ?? text : text;
  return interpolate(template, vars);
}

/** Maps a device locale identifier ("es_BZ", "en-US", "es") to a supported language. */
export function languageFromLocale(locale: string | undefined | null): Language {
  return (locale ?? '').toLowerCase().startsWith('es') ? 'es' : 'en';
}

export function resolveLanguage(preference: LanguagePreference, configDefault: LanguagePreference, deviceLocale: string | undefined | null): Language {
  if (preference !== 'auto') return preference;
  if (configDefault !== 'auto') return configDefault;
  return languageFromLocale(deviceLocale);
}
