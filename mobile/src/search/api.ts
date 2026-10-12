/**
 * Phase 2 search-box client: queries Nominatim (addresses/places) and
 * Typesense (POIs) in parallel and returns one merged, ranked list.
 *
 * NOTE: 127.0.0.1 here resolves to the host Mac from the iOS Simulator (same
 * as the tile server in src/styles/basic.json) — this only works because
 * we're targeting the Simulator, not a physical device. See docs/PLAN.md
 * Phase 4/production notes for what changes when this ships for real
 * (these URLs become real API endpoints, not localhost).
 */

import { NOMINATIM_URL, TYPESENSE_URL, TYPESENSE_SEARCH_KEY } from '../config';

import { parsePlusCodeQuery } from '../pluscodes/pluscodes';
import { parseCoordinateQuery } from './coordinates';
import { getSearchReference } from './searchReference';
import { getActiveLanguage } from '../i18n/translate';


export type SearchResult = {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  kind: 'place' | 'poi';
  /** Free-text opening hours (OSM syntax where known) — only for our own POIs. */
  hours?: string;
};

type NominatimHit = {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  addresstype?: string;
};

type TypesenseHit = {
  document: {
    id: string;
    name: string;
    category: string;
    location: [number, number]; // [lat, lon]
    hours?: string;
  };
};

async function searchPlaces(query: string): Promise<SearchResult[]> {
  const url = `${NOMINATIM_URL}/search?q=${encodeURIComponent(
    query,
  )}&format=json&limit=5&countrycodes=bz`;
  const res = await fetch(url, { headers: { 'Accept-Language': getActiveLanguage() === 'es' ? 'es,en;q=0.5' : 'en' } });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const hits: NominatimHit[] = await res.json();
  return hits.map(h => ({
    id: `place-${h.place_id}`,
    name: h.name || h.display_name.split(',')[0],
    subtitle: h.display_name,
    lat: parseFloat(h.lat),
    lon: parseFloat(h.lon),
    kind: 'place' as const,
  }));
}

async function searchPOIs(query: string): Promise<SearchResult[]> {
  const url =
    `${TYPESENSE_URL}/collections/pois/documents/search?` +
    `q=${encodeURIComponent(query)}&query_by=name&per_page=5`;
  const res = await fetch(url, {
    headers: { 'X-TYPESENSE-API-KEY': TYPESENSE_SEARCH_KEY },
  });
  if (!res.ok) throw new Error(`Typesense ${res.status}`);
  const body: { hits: TypesenseHit[] } = await res.json();
  return body.hits.map(h => ({
    id: `poi-${h.document.id}`,
    name: h.document.name,
    subtitle: h.document.category.replace('_', ' '),
    lat: h.document.location[0],
    lon: h.document.location[1],
    kind: 'poi' as const,
    hours: h.document.hours,
  }));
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
export async function reverseGeocode(lat: number, lon: number): Promise<SearchResult> {
  const url = `${NOMINATIM_URL}/reverse?lat=${lat}&lon=${lon}&format=jsonv2`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const hit: NominatimHit = await res.json();
  return {
    id: `place-${hit.place_id}`,
    name: hit.name || hit.display_name.split(',')[0],
    subtitle: hit.display_name,
    lat,
    lon, // the point the user actually picked, not hit.lat/hit.lon (Nominatim
    // can snap to the nearest feature's own coordinate — e.g. a road
    // centerline point some meters away — which would visibly disagree
    // with where the on-screen pin was actually sitting)
    kind: 'place' as const,
  };
}

/**
 * Runs both searches in parallel. Either can fail independently (e.g. one
 * service down) without losing the other's results.
 */
export async function searchAll(query: string): Promise<SearchResult[]> {
  // A pasted Plus Code is an exact location, not a text query — answer it
  // locally (offline, instant) instead of sending it to Nominatim, which
  // would just fuzzy-match it against place names.
  const coords = parseCoordinateQuery(query);
  if (coords) {
    return [
      {
        id: `coords:${coords.lat.toFixed(5)},${coords.lon.toFixed(5)}`,
        name: `📍 ${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`,
        subtitle: 'Coordinates',
        lat: coords.lat,
        lon: coords.lon,
        kind: 'place',
      },
    ];
  }
  const plus = parsePlusCodeQuery(query, getSearchReference());
  if (plus) {
    return [
      {
        id: `pluscode:${plus.code}`,
        name: `📍 ${plus.code}`,
        subtitle: 'Plus Code',
        lat: plus.lat,
        lon: plus.lon,
        kind: 'place',
      },
    ];
  }
  const [places, pois] = await Promise.allSettled([
    searchPlaces(query),
    searchPOIs(query),
  ]);
  const results: SearchResult[] = [];
  if (places.status === 'fulfilled') results.push(...places.value);
  if (pois.status === 'fulfilled') results.push(...pois.value);
  // POIs first — a named-business match ("Sinatra Restaurant") is usually
  // more useful than a broad place match for the same query.
  return results.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'poi' ? -1 : 1));
}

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
  radiusKm = 8,
): Promise<SearchResult[]> {
  const filterBy = `category:=${category} && location:(${center.lat}, ${center.lon}, ${radiusKm} km)`;
  const sortBy = `location(${center.lat},${center.lon}):asc`;
  const url =
    `${TYPESENSE_URL}/collections/pois/documents/search?q=*&query_by=name` +
    `&filter_by=${encodeURIComponent(filterBy)}&sort_by=${encodeURIComponent(sortBy)}&per_page=50`;
  const res = await fetch(url, {
    headers: { 'X-TYPESENSE-API-KEY': TYPESENSE_SEARCH_KEY },
  });
  if (!res.ok) throw new Error(`Typesense ${res.status}`);
  const body: { hits: TypesenseHit[] } = await res.json();
  return body.hits.map(h => ({
    id: `poi-${h.document.id}`,
    name: h.document.name,
    subtitle: h.document.category.replace('_', ' '),
    lat: h.document.location[0],
    lon: h.document.location[1],
    kind: 'poi' as const,
    hours: h.document.hours,
  }));
}
