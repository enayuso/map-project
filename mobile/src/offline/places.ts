import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { haversineKm } from '../categories/categories';
import type { LatLon } from '../pluscodes/pluscodes';
import type { SearchMatch, SearchResult } from '../search/api';
import { includesSearchPhrase, isLocalSearchTerm, NEARBY_RADIUS_KM } from '../search/localSearch';
import { listOfflinePacks } from './api';

const storage = createAsyncStorage('offline_places');
const prefix = (id: string) => `v1:${id}:`;
const manifestKey = (id: string) => `${prefix(id)}pages`;

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

type IndexedPlace = { place: SearchResult; downloadedAt: number | null; names: string[]; words: string[]; details: string[] };
let searchIndex: Promise<IndexedPlace[] | null> | undefined;

type PlaceDownload = { pages: number; downloadedAt?: string };

export async function getOfflinePlaceDownload(id: string): Promise<PlaceDownload | null> {
  const raw = await storage.getItem(manifestKey(id));
  if (raw === null) return null;
  const parsed = JSON.parse(raw) as number | PlaceDownload | null;
  const download = typeof parsed === 'number' ? { pages: parsed } : parsed;
  return download && Number.isInteger(download.pages) && download.pages >= 0 ? download : null;
}

export async function saveOfflinePlaces(id: string, pages: SearchResult[][]): Promise<void> {
  // Each page is a small SQLite row. Commit the manifest with its pages so
  // search only reads downloads that made it all the way to disk.
  const download: PlaceDownload = { pages: pages.length, downloadedAt: new Date().toISOString() };
  const entries: Record<string, string> = { [manifestKey(id)]: JSON.stringify(download) };
  pages.forEach((page, i) => { entries[`${prefix(id)}${i}`] = JSON.stringify(page); });
  await storage.setMany(entries);
  searchIndex = undefined;
}

export async function removeOfflinePlaces(id: string): Promise<void> {
  searchIndex = undefined;
  try {
    const keys = (await storage.getAllKeys()).filter(key => key.startsWith(prefix(id)));
    if (keys.length) await storage.removeMany(keys);
  } finally {
    searchIndex = undefined;
  }
}

async function readPack(id: string): Promise<{ places: SearchResult[]; downloadedAt: number | null } | null> {
  const download = await getOfflinePlaceDownload(id);
  if (!download) return null;
  const keys = Array.from({ length: download.pages }, (_, i) => `${prefix(id)}${i}`);
  const stored = await storage.getMany(keys);
  const results: SearchResult[] = [];
  for (const key of keys) {
    const page = stored[key];
    if (!page) return null;
    results.push(...JSON.parse(page) as SearchResult[]);
  }
  const timestamp = Date.parse(download.downloadedAt ?? '');
  return { places: results, downloadedAt: Number.isFinite(timestamp) ? timestamp : null };
}

async function buildSearchIndex(): Promise<IndexedPlace[] | null> {
  const keys = new Set(await storage.getAllKeys());
  if (!keys.size) return null;
  // A deleted map must never contribute results, even if the app closed
  // between removing its native pack and cleaning up these records.
  const packs = (await listOfflinePacks()).filter(pack => keys.has(manifestKey(pack.id)));
  const prepared = await Promise.all(packs.map(pack => readPack(pack.id).catch(() => null)));
  const downloads = prepared.filter(pack => pack !== null).sort((a, b) => (a.downloadedAt ?? 0) - (b.downloadedAt ?? 0));
  if (!downloads.length) return null;
  const unique = new Map<string, Pick<IndexedPlace, 'place' | 'downloadedAt'>>();
  for (const { places, downloadedAt } of downloads) {
    places.forEach(place => { unique.set(place.id, { place, downloadedAt }); });
  }
  return Array.from(unique.values(), entry => {
    const { place } = entry;
    const names = [place.name, ...(place.aliases ?? [])].map(normalize);
    return {
      ...entry,
      names,
      words: names.join(' ').split(' '),
      details: [
        ...names,
        ...[place.category, place.locality, place.address].filter((part): part is string => !!part).map(normalize),
      ].join(' ').split(' '),
    };
  });
}

function matchRank(query: string, tokens: string[], { names, words, details }: IndexedPlace): number {
  if (names[0] === query) return 5;
  if (names.includes(query)) return 4;
  if (names.some(name => name.startsWith(query))) return 3;
  if (tokens.every(token => words.some(word => word.startsWith(token)))) return 2;
  return tokens.every(token => details.some(word => word.startsWith(token))) ? 1 : 0;
}

async function getSearchIndex(): Promise<IndexedPlace[] | null> {
  const pending = searchIndex ??= buildSearchIndex();
  try {
    const index = await pending;
    return pending === searchIndex ? index : getSearchIndex();
  } catch {
    if (searchIndex === pending) searchIndex = undefined;
    return null;
  }
}

/** null means no downloaded search data. An empty array means no match. */
export async function searchOfflinePlaces(query: string, reference: LatLon): Promise<SearchMatch[] | null> {
  const term = normalize(query);
  if (term.length < 2) return null;
  const index = await getSearchIndex();
  if (!index) return null;

  const tokens = term.split(' ');
  const localLookup = isLocalSearchTerm(term);
  return index.flatMap(entry => {
    const rank = matchRank(term, tokens, entry);
    if (!rank) return [];
    const distance = haversineKm(reference, entry.place);
    const nearby = localLookup && distance <= NEARBY_RADIUS_KM &&
      entry.names.some(name => includesSearchPhrase(name, term));
    return [{ entry, rank, distance, nearby: Number(nearby) }];
  })
    .sort((a, b) => b.nearby - a.nearby || b.rank - a.rank || a.distance - b.distance)
    .slice(0, 7)
    .map(({ entry }) => ({ ...entry.place, downloadedAt: entry.downloadedAt }));
}

export async function searchOfflineNearbyPlaces(category: string, center: LatLon, radiusKm: number): Promise<SearchResult[]> {
  const index = await getSearchIndex();
  return (index ?? []).flatMap(({ place }) => {
    if (place.category !== category) return [];
    const distance = haversineKm(center, place);
    return distance <= radiusKm ? [{ place, distance }] : [];
  })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 50)
    .map(({ place }) => place);
}
