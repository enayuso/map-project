/**
 * Saved places + recent searches — persisted locally via AsyncStorage, no
 * backend involved. This is the other half of "tap a place, see it later"
 * that Kakao/Naver offer alongside search and category browsing: a save button
 * on the place card, and a recents/saved shortcut when the search box is
 * empty (see SearchBox.tsx).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SearchResult } from '../search/api';

const FAVORITES_KEY = 'belizemap:favorites';
const RECENTS_KEY = 'belizemap:recent-searches';
const MAX_RECENTS = 20;

// Serialize read/modify/write operations so rapid selections and removals do
// not overwrite each other. The same queue also orders a clear against an add.
let pendingWrite: Promise<unknown> = Promise.resolve();

function updateList(key: string, update: (places: SearchResult[]) => SearchResult[]): Promise<SearchResult[]> {
  const result = pendingWrite.then(async () => {
    const next = update(await readList(key));
    await writeList(key, next);
    return next;
  });
  pendingWrite = result.catch(() => {});
  return result;
}

async function readList(key: string): Promise<SearchResult[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Earlier builds prefixed coordinate and Plus Code names with a map pin.
    return parsed.map((place: SearchResult) =>
      typeof place?.id === 'string' && /^(coords|pluscode):/.test(place.id) &&
      typeof place.name === 'string' && place.name.startsWith('📍 ')
        ? { ...place, name: place.name.slice('📍 '.length) }
        : place,
    );
  } catch {
    // Corrupt or missing storage shouldn't crash the app — just start fresh.
    return [];
  }
}

async function writeList(key: string, list: SearchResult[]): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Best-effort persistence; losing a save isn't worth surfacing an error
    // for on a hobby-scale local cache.
  }
}

export function getFavorites(): Promise<SearchResult[]> {
  return readList(FAVORITES_KEY);
}

export function addFavorite(place: SearchResult): Promise<SearchResult[]> {
  return updateList(FAVORITES_KEY, places => places.some(p => p.id === place.id) ? places : [place, ...places]);
}

export function removeFavorite(id: string): Promise<SearchResult[]> {
  return updateList(FAVORITES_KEY, places => places.filter(p => p.id !== id));
}

export function getRecentSearches(): Promise<SearchResult[]> {
  return readList(RECENTS_KEY);
}

export function addRecentSearch(place: SearchResult): Promise<SearchResult[]> {
  return updateList(RECENTS_KEY, places => [place, ...places.filter(p => p.id !== place.id)].slice(0, MAX_RECENTS));
}

export function removeRecentSearch(id: string): Promise<SearchResult[]> {
  return updateList(RECENTS_KEY, places => places.filter(p => p.id !== id));
}

/** Keep Spotlight re-indexing in sync by returning the new list to the caller. */
export function clearRecentSearches(): Promise<SearchResult[]> {
  return updateList(RECENTS_KEY, () => []);
}
