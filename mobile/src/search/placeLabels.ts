import { translate, type Language } from '../i18n/translate';
import type { SearchResult } from './api';

const CATEGORY_LABELS: Record<string, string> = {
  bank_atm: 'Bank or ATM',
  dive_watersports: 'Diving and water sports',
  hotel_lodging: 'Lodging',
  worship: 'Place of worship',
};

export function placeCategoryLabel(category: string | undefined, lang: Language): string | undefined {
  const words = category?.replaceAll('_', ' ');
  if (!words || ['other', 'place', 'yes'].includes(words)) return;
  const label = CATEGORY_LABELS[category ?? ''] ?? words[0].toUpperCase() + words.slice(1);
  return translate(label, undefined, lang);
}

export function placeSubtitle(place: SearchResult, lang: Language): string {
  const rawCategory = place.category?.replaceAll('_', ' ');
  const generated = [rawCategory, place.locality].filter(Boolean).join(' · ');
  if (place.subtitle === generated && !place.address) {
    return [placeCategoryLabel(place.category, lang), place.locality].filter(Boolean).join(' · ');
  }
  if (place.id.startsWith('coords:') || place.id.startsWith('pluscode:')) return translate(place.subtitle, undefined, lang);
  const separator = place.subtitle.indexOf(',');
  if (separator > 0) {
    const placeName = place.name.normalize('NFC').trim().toLowerCase();
    const firstPart = place.subtitle.slice(0, separator).normalize('NFC').trim().toLowerCase();
    if (firstPart === placeName) return place.subtitle.slice(separator + 1).trim();
  }
  return place.subtitle;
}
