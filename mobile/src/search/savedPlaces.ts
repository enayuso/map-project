import type { SearchResult } from './api';

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function indexSavedPlaces(
  favorites: SearchResult[],
  shortcuts: { label: string; place: SearchResult | null }[],
) {
  const index = new Map<string, { place: SearchResult; words: string[] }>();
  for (const place of favorites) {
    index.set(place.id, { place, words: normalize(`${place.name} ${place.subtitle ?? ''}`).split(' ') });
  }
  for (const { place, label } of shortcuts) {
    if (!place) continue;
    const entry = index.get(place.id);
    if (entry) entry.words.push(...normalize(label).split(' '));
    else index.set(place.id, { place, words: normalize(`${place.name} ${place.subtitle ?? ''} ${label}`).split(' ') });
  }
  return [...index.values()];
}

export function findSavedPlaces(query: string, index: ReturnType<typeof indexSavedPlaces>): SearchResult[] {
  const normalized = normalize(query);
  if (normalized.length < 2) return [];
  const terms = normalized.split(' ');
  return index.filter(({ words }) => terms.every(term => words.some(word => word.startsWith(term))))
    .slice(0, 6).map(({ place }) => place);
}
