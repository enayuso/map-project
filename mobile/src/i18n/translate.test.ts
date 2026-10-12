// Node built-ins (no @types/node in this project) — only this test touches the filesystem.
declare const require: (m: string) => any;
declare const __dirname: string;
const fs = require('fs');
const path = require('path');
import { ES } from './es';
import { interpolate, languageFromLocale, resolveLanguage, translate } from './translate';

const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

describe('translate', () => {
  it('returns English unchanged and falls back to English for unknown keys', () => {
    expect(translate('Directions', undefined, 'en')).toBe('Directions');
    expect(translate('Some brand new string', undefined, 'es')).toBe('Some brand new string');
  });

  it('translates and interpolates in Spanish', () => {
    expect(translate('Directions', undefined, 'es')).toBe('Cómo llegar');
    expect(translate('{dist} ahead', { dist: '3 km' }, 'es')).toBe('a 3 km por delante');
  });

  it('leaves unknown placeholders alone', () => {
    expect(interpolate('hi {name} {other}', { name: 'Ana' })).toBe('hi Ana {other}');
  });

  it('detects the language from device locale and honours preferences', () => {
    expect(languageFromLocale('es_BZ')).toBe('es');
    expect(languageFromLocale('es')).toBe('es');
    expect(languageFromLocale('en_US')).toBe('en');
    expect(languageFromLocale(undefined)).toBe('en');
    expect(resolveLanguage('auto', 'auto', 'es_MX')).toBe('es');
    expect(resolveLanguage('en', 'auto', 'es_MX')).toBe('en');
    expect(resolveLanguage('auto', 'es', 'en_US')).toBe('es'); // console default for new installs
    expect(resolveLanguage('en', 'es', 'es_MX')).toBe('en'); // the user's own choice wins
  });
});

describe('Spanish dictionary', () => {
  it('keeps every {placeholder} identical to the English source', () => {
    for (const [en, es] of Object.entries(ES)) {
      expect({ key: en, vars: placeholders(es) }).toEqual({ key: en, vars: placeholders(en) });
    }
  });

  it('has no empty translations', () => {
    for (const [en, es] of Object.entries(ES)) expect({ key: en, empty: es.trim() === '' }).toEqual({ key: en, empty: false });
  });

  it('covers every string literal passed to t()/translate() in the source', () => {
    const root = path.join(__dirname, '..');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of fs.readdirSync(d)) {
        const p = path.join(d, f);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) && !p.includes(`${path.sep}i18n${path.sep}`)) files.push(p);
      }
    };
    walk(root);
    files.push(path.join(root, '..', 'App.tsx'));
    const missing: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\b(?:t|translate)\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const key = m[1].replace(/\\'/g, "'");
        if (!(key in ES)) missing.push(`${path.relative(root, f)}: ${key}`);
      }
      for (const m of src.matchAll(/\b(?:t|translate)\(\s*"([^"]*)"/g)) {
        if (!(m[1] in ES)) missing.push(`${path.relative(root, f)}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
