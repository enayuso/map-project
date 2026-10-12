/**
 * Picks the Spanish version of a curated-content field (`description` -> `descriptionEs`)
 * when the app is in Spanish and the backend supplied one, otherwise the English original.
 * Curated content lives in sharing/data/*.json; its Spanish fields are unreviewed drafts
 * (see the `_comment` in each file).
 */
export function localized<T extends Record<string, any>>(item: T, field: keyof T & string, lang: 'en' | 'es'): string {
  if (lang === 'es') {
    const es = item[`${field}Es`];
    if (typeof es === 'string' && es.trim() !== '') return es;
  }
  return item[field] as string;
}
