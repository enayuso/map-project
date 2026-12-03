import { formatDistance } from '../units/units';
/**
 * Category quick-filter data for the Kakao/Naver-style browsing bar
 * (CategoryBar.tsx / CategoryResultsSheet.tsx).
 *
 * The nearby shortcuts cover a subset of the categories in the search index.
 */

import type { IconName } from '../ui/Icon';
import type { SearchResult } from '../search/api';

export type Category = {
  key: string;
  label: string;
  icon: IconName;
};

export const CATEGORIES: Category[] = [
  { key: 'restaurant', label: 'Food', icon: 'utensils' },
  { key: 'cafe', label: 'Cafes', icon: 'coffee' },
  { key: 'grocery', label: 'Grocery', icon: 'shopping-cart' },
  { key: 'fuel', label: 'Gas', icon: 'fuel' },
  { key: 'bank_atm', label: 'Bank/ATM', icon: 'banknote' },
  { key: 'pharmacy', label: 'Pharmacy', icon: 'pill' },
  { key: 'hotel_lodging', label: 'Hotels', icon: 'bed-double' },
  { key: 'attraction', label: 'Attractions', icon: 'ticket' },
  { key: 'bar', label: 'Bars', icon: 'wine' },
  { key: 'healthcare', label: 'Health', icon: 'stethoscope' },
  { key: 'fitness', label: 'Gyms', icon: 'person-walking' },
  { key: 'library', label: 'Libraries', icon: 'file-text' },
];

export function categoryLabel(key: string): string {
  return CATEGORIES.find(c => c.key === key)?.label ?? key;
}

/** A category search hit with its distance from the query center attached. */
export type NearbyResult = SearchResult & { distanceKm: number };

/** Great-circle distance in km between two points (haversine). */
export function haversineKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** "180 m" under 1km, "1.8 km" above — matches how Kakao/Naver show distance. */
export function formatDistanceKm(km: number): string {
  return formatDistance(km);
}
