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

export type PrivatePlaceDetails = { nickname: string; note: string };
export type SavedPlace = { place: SearchResult; privateDetails?: PrivatePlaceDetails };
type StoredFavorite = SearchResult & { privateDetails?: PrivatePlaceDetails };

// Serialize read/modify/write operations so rapid selections and removals do
// not overwrite each other. The same queue also orders a clear against an add.
let pendingWrite: Promise<unknown> = Promise.resolve();

function updateList<T extends SearchResult>(key: string, update: (places: T[]) => T[], strict = false): Promise<T[]> {
  const result = pendingWrite.then(async () => {
    const next = update(await readList<T>(key, strict));
    await writeList(key, next, strict);
    return next;
  });
  pendingWrite = result.catch(() => {});
  return result;
}

async function readList<T extends SearchResult>(key: string, strict = false): Promise<T[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as T[];
    if (!Array.isArray(parsed)) throw new Error('Invalid saved places');
    // Earlier builds prefixed coordinate and Plus Code names with a map pin.
    return parsed.map(place =>
      typeof place?.id === 'string' && /^(coords|pluscode):/.test(place.id) &&
      typeof place.name === 'string' && place.name.startsWith('📍 ')
        ? { ...place, name: place.name.slice('📍 '.length) }
        : place,
    );
  } catch (error) {
    if (strict) throw error;
    // Corrupt or missing storage shouldn't crash the app — just start fresh.
    return [];
  }
}

async function writeList(key: string, list: SearchResult[], strict: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(list));
  } catch (error) {
    if (strict) throw error;
    // Best-effort persistence; losing a save isn't worth surfacing an error
    // for on a hobby-scale local cache.
  }
}

// Keep private fields outside SearchResult, which also flows to shareable lists,
// recents, directions and OS integrations.
function unpackFavorites(entries: StoredFavorite[]): SavedPlace[] {
  return entries.map(({ privateDetails, ...place }) => ({ place, privateDetails }));
}

export function getFavorites(): Promise<SavedPlace[]> {
  return readList<StoredFavorite>(FAVORITES_KEY).then(unpackFavorites);
}

export function addFavorite(place: SearchResult): Promise<SavedPlace[]> {
  return updateList<StoredFavorite>(FAVORITES_KEY, places => places.some(p => p.id === place.id) ? places : [place, ...places], true)
    .then(unpackFavorites);
}

export function removeFavorite(id: string): Promise<SavedPlace[]> {
  return updateList<StoredFavorite>(FAVORITES_KEY, places => places.filter(p => p.id !== id), true).then(unpackFavorites);
}

export function updateFavoriteDetails(id: string, details: PrivatePlaceDetails): Promise<SavedPlace[]> {
  const nickname = details.nickname.trim();
  const note = details.note.trim();
  const privateDetails = nickname || note ? { nickname, note } : undefined;
  return updateList<StoredFavorite>(FAVORITES_KEY, places => {
    if (!places.some(place => place.id === id)) throw new Error('Saved place no longer exists');
    return places.map(place => place.id === id ? { ...place, privateDetails } : place);
  }, true).then(unpackFavorites);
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
