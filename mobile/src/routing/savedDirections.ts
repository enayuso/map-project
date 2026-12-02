import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SearchResult } from '../search/api';
import type { Costing } from './api';

const STORAGE_KEY = 'belizemap:saved-directions:v1';
const CURRENT_LOCATION = 'current-location';
const SAVED_POINT = 'saved-point:';

export type SavedDirections = {
  id: string;
  origin: SearchResult;
  destination: SearchResult;
  costing: Costing;
  preferPaved: boolean;
};

export function isSavedLocation(place: SearchResult): boolean {
  return place.id.startsWith(SAVED_POINT);
}

function snapshotEndpoint(place: SearchResult): SearchResult {
  if (place.id !== CURRENT_LOCATION) return place;
  const id = `${SAVED_POINT}${place.lat.toFixed(6)},${place.lon.toFixed(6)}`;
  return { ...place, id, name: 'Saved location', subtitle: '' };
}

export function makeSavedDirections(
  origin: SearchResult, destination: SearchResult, costing: Costing, preferPaved: boolean,
): SavedDirections {
  const start = snapshotEndpoint(origin);
  const finish = snapshotEndpoint(destination);
  const paved = costing === 'auto' && preferPaved;
  return {
    id: JSON.stringify([start.id, finish.id, costing, paved]),
    origin: start,
    destination: finish,
    costing,
    preferPaved: paved,
  };
}

function isPlace(value: unknown): value is SearchResult {
  const place = value as Partial<SearchResult> | null;
  return !!place && typeof place.id === 'string' && typeof place.name === 'string' &&
    typeof place.subtitle === 'string' && Number.isFinite(place.lat) && Number.isFinite(place.lon) &&
    (place.kind === 'poi' || place.kind === 'place');
}

function isSavedDirections(value: unknown): value is SavedDirections {
  const item = value as Partial<SavedDirections> | null;
  return !!item && typeof item.id === 'string' && isPlace(item.origin) && isPlace(item.destination) &&
    (item.costing === 'auto' || item.costing === 'pedestrian' || item.costing === 'bicycle') &&
    typeof item.preferPaved === 'boolean';
}

export async function listSavedDirections(): Promise<SavedDirections[]> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (!value) return [];
  try {
    const items: unknown = JSON.parse(value);
    return Array.isArray(items) ? items.filter(isSavedDirections) : [];
  } catch {
    return [];
  }
}

let pendingWrite: Promise<unknown> = Promise.resolve();

function update(transaction: (items: SavedDirections[]) => SavedDirections[]) {
  const result = pendingWrite.then(async () => {
    const next = transaction(await listSavedDirections());
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    return next;
  });
  pendingWrite = result.catch(() => {});
  return result;
}

export function toggleSavedDirections(item: SavedDirections): Promise<SavedDirections[]> {
  return update(items => items.some(saved => saved.id === item.id)
    ? items.filter(saved => saved.id !== item.id)
    : [item, ...items]);
}

export function removeSavedDirections(id: string): Promise<SavedDirections[]> {
  return update(items => items.filter(item => item.id !== id));
}
