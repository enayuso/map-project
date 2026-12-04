import { NOMINATIM_URL, TYPESENSE_URL, TYPESENSE_SEARCH_KEY } from '../config';
import type { LngLatBounds } from '@maplibre/maplibre-react-native';
import { withRequestTimeout } from '../network/request';
import { haversineKm } from '../categories/categories';
import { searchOfflineNearbyPlaces, searchOfflinePlaces } from '../offline/places';

import { parsePlusCodeQuery, type LatLon } from '../pluscodes/pluscodes';
import { parseCoordinateQuery } from './coordinates';
import { getSearchReference } from './searchReference';
import { getActiveLanguage } from '../i18n/translate';
import { includesSearchPhrase, isLocalSearchTerm, NEARBY_RADIUS_KM } from './localSearch';


export type SearchResult = {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  kind: 'place' | 'poi';
  category?: string;
  locality?: string;
  osmRef?: string;
  obsoleteOsmRefs?: string[];
  /** Free-text opening hours (OSM syntax where known) — only for our own POIs. */
  hours?: string;
  hoursKind?: 'clinic';
  aliases?: string[];
  address?: string;
  phone?: string;
  website?: string;
  infoSourceUrl?: string;
  infoVerifiedOn?: string;
};

/** A null date marks an older download with no recorded timestamp. */
export type SearchMatch = SearchResult & { downloadedAt?: number | null };

type NominatimHit = {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  osm_id?: number;
  osm_type?: string;
  address?: Partial<Record<'city' | 'town' | 'village' | 'municipality' | 'hamlet', string>>;
  addresstype?: string;
  type?: string;
};

type TypesenseHit = {
  document: {
    id: string;
    name: string;
    category: string;
    osm_tag?: string;
    source?: string;
    location: [number, number]; // [lat, lon]
    hours?: string;
    hours_kind?: 'clinic';
    aliases?: string[];
    address?: string;
    phone?: string;
    website?: string;
    info_source_url?: string;
    info_verified_on?: string;
    osm_ref?: string;
    obsolete_osm_refs?: string[];
    locality?: string;
    district?: string;
  };
};

const SEARCH_TIMEOUT_MS = 6500;

function normalizeName(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

function placeFromHit(hit: NominatimHit): SearchResult {
  return {
    id: `place-${hit.place_id}`,
    name: hit.name || hit.display_name.split(',')[0],
    subtitle: hit.display_name,
    lat: Number(hit.lat),
    lon: Number(hit.lon),
    kind: 'place',
    category: hit.addresstype ?? hit.type,
    osmRef: hit.osm_type && hit.osm_id ? `${hit.osm_type}/${hit.osm_id}` : undefined,
  };
}

async function searchPlaces(query: string, { lat, lon }: LatLon, parent?: AbortSignal): Promise<SearchResult[]> {
  // Bias the map's vicinity without excluding candidates elsewhere in Belize.
  const viewbox = [lon - 0.15, lat + 0.15, lon + 0.15, lat - 0.15].join(',');
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '7', countrycodes: 'bz', viewbox });
  return withRequestTimeout(async signal => {
    const res = await fetch(`${NOMINATIM_URL}/search?${params}`, {
      signal,
      headers: { 'Accept-Language': getActiveLanguage() === 'es' ? 'es,en;q=0.5' : 'en' },
    });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    const hits: NominatimHit[] = await res.json();
    return hits.map(placeFromHit);
  }, SEARCH_TIMEOUT_MS, parent);
}

function indexedOsmRef(id: string): string | undefined {
  if (/^\d+$/.test(id)) return `node/${id}`;
  if (/^area-\d+$/.test(id)) return `way/${id.slice(5)}`;
  if (/^area--\d+$/.test(id)) return `relation/${id.slice(6)}`;
}

function poiFromHit({ document }: TypesenseHit): SearchResult {
  const locality = [...new Set([document.locality, document.district].filter(Boolean))];
  const tag = document.source === 'osm' ? document.osm_tag?.split('=')[1] : undefined;
  const category = document.category === 'other' ? tag : document.category;
  const osmRef = document.osm_ref ?? (document.source === 'osm' ? indexedOsmRef(document.id) : undefined);
  return {
    id: `poi-${document.id}`,
    name: document.name,
    subtitle: document.address ?? [category?.replaceAll('_', ' '), ...locality].filter(Boolean).join(' · '),
    lat: document.location[0],
    lon: document.location[1],
    kind: 'poi',
    category,
    osmRef,
    obsoleteOsmRefs: document.obsolete_osm_refs,
    locality: locality.join(' · ') || undefined,
    hours: document.hours,
    hoursKind: document.hours_kind,
    aliases: document.aliases,
    address: document.address,
    phone: document.phone,
    website: document.website,
    infoSourceUrl: document.info_source_url,
    infoVerifiedOn: document.info_verified_on,
  };
}

async function fetchPoiPage(params: URLSearchParams, parent?: AbortSignal, defaultSort?: string) {
  return withRequestTimeout(async signal => {
    const request = (collection: string) =>
      fetch(`${TYPESENSE_URL}/collections/${collection}/documents/search?${params}`, {
        signal,
        headers: { 'X-TYPESENSE-API-KEY': TYPESENSE_SEARCH_KEY },
      });
    let res = await request('pois_live');
    if (res.status === 400 && defaultSort) {
      params.set('sort_by', defaultSort);
      res = await request('pois_live');
    }
    if ([401, 403, 404].includes(res.status)) {
      // The first release can still read a server with the original collection.
      params.set('query_by', 'name');
      params.delete('query_by_weights');
      if (defaultSort) params.set('sort_by', defaultSort);
      res = await request('pois');
    }
    if (!res.ok) throw new Error(`Typesense ${res.status}`);
    const body: { found: number; hits: TypesenseHit[] } = await res.json();
    return { found: body.found, results: body.hits.map(poiFromHit) };
  }, SEARCH_TIMEOUT_MS, parent);
}

async function fetchPois(params: URLSearchParams, parent?: AbortSignal, defaultSort?: string): Promise<SearchResult[]> {
  return (await fetchPoiPage(params, parent, defaultSort)).results;
}

export class OfflinePlaceAreaTooLargeError extends Error {}

/** Snapshot the indexed places within a MapLibre pack's downloaded bounds. */
export async function fetchOfflinePlacePages(
  [west, south, east, north]: LngLatBounds,
  signal?: AbortSignal,
): Promise<SearchResult[][]> {
  const pageSize = 200;
  const limit = 20_000;
  const pages: SearchResult[][] = [];
  const params = new URLSearchParams({
    q: '*',
    query_by: 'name',
    filter_by: `location:(${south},${west},${south},${east},${north},${east},${north},${west})`,
    sort_by: '_seq_id:asc',
    per_page: String(pageSize),
    highlight_fields: 'none',
  });
  let total: number | undefined;
  for (let offset = 0; offset < limit; offset += pageSize) {
    params.set('page', String(offset / pageSize + 1));
    const { found, results } = await fetchPoiPage(params, signal);
    if (found > limit) throw new OfflinePlaceAreaTooLargeError('Too many places in the downloaded area');
    total ??= found;
    if (!Number.isInteger(found) || found < 0 || found !== total ||
      results.length !== Math.min(pageSize, Math.max(0, found - offset))) {
      throw new Error('Incomplete offline place results');
    }
    if (results.length) {
      // The server's polygon follows geodesic edges. Keep every record
      // within the same coordinate bounds as the native tile pack.
      pages.push(results.filter(place =>
        place.lat >= south && place.lat <= north && place.lon >= west && place.lon <= east,
      ));
    }
    if (offset + pageSize >= found) return pages;
  }
  throw new Error('Incomplete offline place results');
}

/** Resolve a saved or map-selected place by its stable map feature identity. */
export async function findIndexedPlace(osmRef: string, signal?: AbortSignal): Promise<SearchResult | undefined> {
  const match = /^(node|way|relation)\/(\d+)$/.exec(osmRef);
  if (!match) return;
  const [, kind, number] = match;
  const id = kind === 'node' ? number : kind === 'way' ? `area-${number}` : `area--${number}`;
  const results = await fetchPois(new URLSearchParams({
    q: '*',
    query_by: 'name',
    filter_by: `id:=${id} || osm_ref:=\`${osmRef}\``,
    per_page: '2',
  }), signal);
  return results.find(result => result.osmRef === osmRef && result.infoSourceUrl) ??
    results.find(result => result.osmRef === osmRef);
}

function searchPOIs(query: string, { lat, lon }: LatLon, signal?: AbortSignal): Promise<SearchResult[]> {
  const term = normalizeName(query);
  const localLookup = isLocalSearchTerm(term);
  const defaultSort = `_text_match:desc,location(${lat},${lon}):asc`;
  // Use a fixed vocabulary for filter literals. Keep distant results in the
  // same response, after the local matches, without an extra request.
  const exactTerm = '`' + term + '`';
  const localSort = `_eval(location:(${lat}, ${lon}, ${NEARBY_RADIUS_KM} km) && (name:${exactTerm} || aliases:${exactTerm})):desc`;
  // Include the reviewed archaeological reserve among the short-name matches
  // before the result limit. Other places named Lamanai remain in the results.
  const isLamanai = term === 'lamanai';
  const exactSort = `_eval(name:=${exactTerm} || aliases:=${exactTerm}):desc`;
  const sort = localLookup ? localSort : isLamanai ? exactSort : '';
  return fetchPois(new URLSearchParams({
    q: query,
    query_by: 'name,aliases,locality,district',
    query_by_weights: '8,5,2,1',
    text_match_type: 'max_weight',
    sort_by: sort ? `${sort},${defaultSort}` : defaultSort,
    per_page: '7',
  }), signal, sort ? defaultSort : undefined);
}

export function mergeSearchResults(
  query: string,
  places: SearchMatch[],
  pois: SearchMatch[],
  reference?: LatLon,
): SearchMatch[] {
  const exact = normalizeName(query);
  const match = (result: SearchResult, value: string): number => {
    if (normalizeName(result.name) === value) return 2;
    return result.aliases?.some(alias => normalizeName(alias) === value) ? 1 : 0;
  };
  const results = [...pois];
  for (const place of places) {
    const name = normalizeName(place.name);
    const duplicateIndex = results.findIndex(poi =>
      poi.kind === 'poi' && (place.osmRef && poi.osmRef
        ? place.osmRef === poi.osmRef || poi.obsoleteOsmRefs?.includes(place.osmRef)
        : match(poi, name) > 0 && haversineKm(place, poi) <= 0.05),
    );
    if (duplicateIndex === -1) results.push(place);
    else {
      const poi = results[duplicateIndex];
      results[duplicateIndex] = { ...poi, subtitle: poi.address ?? place.subtitle };
    }
  }
  if (!reference || !isLocalSearchTerm(exact)) {
    return results.sort((a, b) => match(b, exact) - match(a, exact));
  }
  return results
    .map(result => {
      const exactRank = match(result, exact);
      const nearby = haversineKm(reference, result) <= NEARBY_RADIUS_KM && (
        exactRank > 0 || [result.name, ...(result.aliases ?? [])].some(label => {
          const words = normalizeName(label).replace(/[^\p{L}\p{N}]+/gu, ' ');
          return includesSearchPhrase(words, exact);
        })
      );
      return { result, nearby: Number(nearby), exactRank };
    })
    .sort((a, b) => b.nearby - a.nearby || b.exactRank - a.exactRank)
    .map(({ result }) => result);
}

/**
 * Coordinates → a display name/address, for src/routing/MapPointPicker's
 * "pan the map to set a point" flow — Nominatim's own /reverse endpoint,
 * confirmed working directly against real Belize points (see
 * geocoding/README.md), including its nearest-feature fallback in areas
 * with no exact address (e.g. Ambergris Caye resolving to a pier).
 * Nominatim's reverse response shares enough shape with its forward /search
 * hits (place_id/display_name/name/lat/lon) to reuse the same NominatimHit
 * type. Always resolves to exactly one SearchResult — never an array,
 * since a single point has one "best" address, not a ranked list.
 */
export function reverseGeocode(lat: number, lon: number, parent?: AbortSignal): Promise<SearchResult> {
  return withRequestTimeout(async signal => {
    const res = await fetch(`${NOMINATIM_URL}/reverse?lat=${lat}&lon=${lon}&format=jsonv2&addressdetails=1`, { signal });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    const hit: NominatimHit = await res.json();
    const address = hit.address;
    const locality = address?.city || address?.town || address?.village || address?.hamlet || address?.municipality;
    return { ...placeFromHit(hit), lat, lon, locality };
  }, SEARCH_TIMEOUT_MS, parent);
}

/**
 * Runs both searches in parallel. Either can fail independently (e.g. one
 * service down) without losing the other's results.
 */
export async function searchAll(
  query: string,
  { signal, onResults }: {
    signal?: AbortSignal;
    onResults?: (results: SearchMatch[], source?: 'downloaded') => void;
  } = {},
): Promise<SearchMatch[]> {
  // A pasted Plus Code is an exact location, not a text query — answer it
  // locally (offline, instant) instead of sending it to Nominatim, which
  // would just fuzzy-match it against place names.
  const coords = parseCoordinateQuery(query);
  if (coords) {
    return [
      {
        id: `coords:${coords.lat.toFixed(5)},${coords.lon.toFixed(5)}`,
        name: `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`,
        subtitle: 'Coordinates',
        lat: coords.lat,
        lon: coords.lon,
        kind: 'place',
      },
    ];
  }
  const reference = getSearchReference();
  const plus = parsePlusCodeQuery(query, reference);
  if (plus) {
    return [
      {
        id: `pluscode:${plus.code}`,
        name: `${plus.code}`,
        subtitle: 'Plus Code',
        lat: plus.lat,
        lon: plus.lon,
        kind: 'place',
      },
    ];
  }
  let places: SearchResult[] = [];
  let pois: SearchResult[] = [];
  let downloaded: SearchMatch[] | null = null;
  const publish = (offline = false) => {
    const online = mergeSearchResults(query, places, pois, reference);
    const fallback = online.length === 0 && (downloaded?.length || offline) ? downloaded : null;
    const extras = downloaded?.filter(saved => !pois.some(live => live.id === saved.id || (
      saved.osmRef && (live.osmRef === saved.osmRef || live.obsoleteOsmRefs?.includes(saved.osmRef))
    ))) ?? [];
    const results = fallback ?? (extras.length ? mergeSearchResults(query, places, [...pois, ...extras], reference) : online);
    if (!signal?.aborted) onResults?.(results, fallback ? 'downloaded' : undefined);
    return results;
  };
  const [geocoder, index] = await Promise.allSettled([
    searchPlaces(query, reference, signal).then(results => { places = results; publish(); }),
    searchPOIs(query, reference, signal).then(results => { pois = results; publish(); }),
    searchOfflinePlaces(query, reference).then(results => { downloaded = results; publish(); }),
  ]);
  const failedProvider = geocoder.status === 'rejected' ? geocoder : index.status === 'rejected' ? index : null;
  if (failedProvider && places.length === 0 && pois.length === 0) {
    if (downloaded === null) throw failedProvider.reason;
    return publish(true);
  }
  return publish();
}

const legacyNearbyTags: Record<string, string[]> = {
  library: ['amenity=library', 'overture_category=library'],
  fitness: ['leisure=fitness_centre', 'overture_category=gym', 'overture_category=fitness_center'],
};

/**
 * Category-filtered nearby search — powers the category quick-filter bar
 * (see src/categories/). `category` is one of the taxonomy keys from
 * scripts/build_poi_index.py (e.g. "restaurant", "cafe"). Typesense's
 * geopoint filter/sort syntax: `location:(lat, lon, radius km)` and
 * `location(lat,lon):asc` — see search/README.md's geo-radius example,
 * confirmed working there (489 results within 3km of Belize City).
 */
export async function searchNearby(
  category: string,
  center: { lat: number; lon: number },
  radiusKm = NEARBY_RADIUS_KM,
  signal?: AbortSignal,
): Promise<SearchResult[]> {
  const tags = legacyNearbyTags[category];
  const byCategory = tags
    ? `(category:=${category} || osm_tag:=[${tags.map(tag => '`' + tag + '`').join(',')}])`
    : `category:=${category}`;
  return fetchPois(new URLSearchParams({
    q: '*',
    query_by: 'name',
    filter_by: `${byCategory} && location:(${center.lat}, ${center.lon}, ${radiusKm} km)`,
    sort_by: `location(${center.lat},${center.lon}):asc`,
    per_page: '50',
  }), signal);
}

/** Map browsing can show nearby downloaded matches while online results load. */
export async function searchNearbyForMap(
  category: string,
  center: LatLon,
  radiusKm: number,
  { signal, onDownloaded }: { signal?: AbortSignal; onDownloaded?: (places: SearchResult[]) => void } = {},
): Promise<{ places: SearchResult[]; downloaded: boolean }> {
  let onlineReady = false;
  const local = searchOfflineNearbyPlaces(category, center, radiusKm).then(places => {
    if (!onlineReady && places.length > 0 && !signal?.aborted) onDownloaded?.(places);
    return places;
  });
  try {
    const places = await searchNearby(category, center, radiusKm, signal);
    onlineReady = true;
    return { places, downloaded: false };
  } catch (error) {
    if (signal?.aborted) throw error;
    const places = await local;
    if (signal?.aborted || !places.length) throw error;
    return { places, downloaded: true };
  }
}
