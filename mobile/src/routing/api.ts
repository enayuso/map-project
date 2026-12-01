/**
 * Phase 4 routing client: calls our Valhalla service for turn-by-turn
 * directions. See routing/README.md for the backend side.
 *
 * NOTE: 127.0.0.1 resolves to the host Mac from the iOS Simulator only —
 * same caveat as src/search/api.ts and src/styles/basic.json.
 */

import { VALHALLA_URL } from '../config';
import { withRequestTimeout } from '../network/request';
import { getActiveUnits, lengthToKm } from '../units/units';


export type Costing = 'auto' | 'pedestrian' | 'bicycle';

export type LatLon = { lat: number; lon: number };

export type RouteManeuver = {
  instruction: string;
  distanceKm: number;
  durationSec: number;
  /** Valhalla's maneuver type code (turn direction/depart/arrive/roundabout/
   * etc.) — see src/routing/navigation.ts's MANEUVER_ICONS for the mapping. */
  type: number;
  /** Index into RouteResult.geometry.coordinates where this maneuver's
   * instruction applies — e.g. "distance to this coordinate" is exactly
   * "distance to the next turn" for live navigation (src/routing/
   * navigation.ts). */
  beginShapeIndex: number;
  /** Valhalla's speech-ready wording (localized when the route was requested with a
   * `language`): an early heads-up, the line to say just before the turn, and what to
   * say once past it. Absent on some maneuvers (e.g. no alert for the first one). */
  verbalAlert?: string;
  verbalPre?: string;
  verbalPost?: string;
};

export type RouteResult = {
  distanceKm: number;
  durationMin: number;
  hasFerry: boolean;
  geometry: GeoJSON.LineString;
  maneuvers: RouteManeuver[];
  /** Valhalla's encoded polyline6 for this route — kept so speed limits can be looked up
   * along exactly the same path (see speedLimits.ts). */
  encodedShape: string;
};

/**
 * Decodes Valhalla's encoded polyline (precision 1e6, unlike Google's usual
 * 1e5) into [lon, lat] pairs for use as GeoJSON.
 */
function decodePolyline(encoded: string, precision = 6): [number, number][] {
  const factor = Math.pow(10, precision);
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lon += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([lon / factor, lat / factor]);
  }
  return coords;
}

export type RouteOptions = {
  signal?: AbortSignal;
  /**
   * Belize-specific "prefer paved roads" option (see mobile/README.md's
   * "Prefer paved roads" section for the full writeup) — Kakao's own
   * route-options pattern (free-roads-only, major-roads-first, etc.)
   * doesn't translate directly since Belize has no tolls, but "major
   * roads first" maps onto something genuinely local: most roads outside
   * towns are unpaved (docs/research/06-pilot-region-data-audit.md).
   * Wired to Valhalla's real `exclude_unpaved` auto costing option —
   * confirmed empirically against the live service to actually change the
   * computed route (a Cayo-area test route: 13.12km/18.36min without it,
   * 13.64km/19.06min with it), not just accepted-and-ignored. Only
   * meaningful for `auto` — a dirt path is normal, not a defect, for
   * walking/biking, so this is never sent for those costings.
   */
  preferPaved?: boolean;
  /** Valhalla `directions_options.language` (BCP-47, e.g. 'es-ES') — localizes both the
   * on-screen turn list and the spoken wording. Unknown tags fall back to English. */
  language?: string;
  /** Direction of travel (degrees clockwise from north) for the origin — used when rerouting
   * so Valhalla doesn't send a moving vehicle straight back the way it came. */
  heading?: number;
  /** Ask Valhalla for up to this many alternative routes (it only supports this for exactly
   * two locations, and often returns none — e.g. on long single-highway trips). */
  alternates?: number;
};

function parseTrip(trip: any): RouteResult {
  const leg = trip.legs[0];
  // Valhalla reports lengths in the unit we asked for (see fetchRoutes); everything internal is km.
  const km = (n: number) => lengthToKm(n, trip.units);
  const geometry: GeoJSON.LineString = {
    type: 'LineString',
    coordinates: decodePolyline(leg.shape),
  };

  const maneuvers: RouteManeuver[] = leg.maneuvers.map((m: any) => ({
    instruction: m.instruction as string,
    distanceKm: km(m.length as number),
    durationSec: m.time as number,
    type: m.type as number,
    beginShapeIndex: m.begin_shape_index as number,
    verbalAlert: m.verbal_transition_alert_instruction ?? undefined,
    verbalPre: m.verbal_pre_transition_instruction ?? undefined,
    verbalPost: m.verbal_post_transition_instruction ?? undefined,
  }));

  return {
    distanceKm: km(trip.summary.length),
    durationMin: trip.summary.time / 60,
    hasFerry: !!trip.summary.has_ferry,
    geometry,
    maneuvers,
    encodedShape: leg.shape as string,
  };
}

/**
 * The best route first, then any alternatives Valhalla found (see `alternates` in
 * RouteOptions). Alternatives share the main route's shape, so every consumer
 * (navigation, GPX, speed limits, search-along-route) can use any of them.
 */
export async function fetchRoutes(
  origin: LatLon,
  destination: LatLon,
  costing: Costing,
  options?: RouteOptions,
): Promise<RouteResult[]> {
  return withRequestTimeout(async signal => {
    const res = await fetch(`${VALHALLA_URL}/route`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: [
          {
            lat: origin.lat,
            lon: origin.lon,
            ...(options?.heading != null ? { heading: Math.round(options.heading), heading_tolerance: 60 } : {}),
          },
          { lat: destination.lat, lon: destination.lon },
        ],
        costing,
        directions_options: {
          units: getActiveUnits() === 'mi' ? 'miles' : 'kilometers',
          ...(options?.language ? { language: options.language } : {}),
        },
        ...(options?.alternates ? { alternates: options.alternates } : {}),
        ...(costing === 'auto' && options?.preferPaved
          ? { costing_options: { auto: { exclude_unpaved: true } } }
          : {}),
      }),
    });
    const body = await res.json();
    if (!res.ok || !body.trip) {
      throw new Error(body.error || `Valhalla ${res.status}`);
    }
    return [parseTrip(body.trip), ...((body.alternates ?? []) as { trip: unknown }[]).map(a => parseTrip(a.trip))];
  }, 12000, options?.signal);
}

export async function fetchRoute(
  origin: LatLon,
  destination: LatLon,
  costing: Costing,
  options?: RouteOptions,
): Promise<RouteResult> {
  return (await fetchRoutes(origin, destination, costing, options))[0];
}
