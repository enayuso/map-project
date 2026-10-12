/**
 * Speed-limit display during navigation. Limits come from OSM `maxspeed`
 * tags via Valhalla — one /trace_attributes call per route (edge_walk along
 * the route's own shape, no map-matching ambiguity), then pure local math
 * per GPS fix. Coverage is honestly partial: ~16% of Belize's road ways carry
 * `maxspeed`, concentrated on named/main roads, so a limit is shown only
 * where one is known — never guessed. Belize signs speed limits in mph
 * (see gpsSpeedToMph in navigation.ts); Valhalla reports km/h.
 */
import { VALHALLA_URL } from '../config';

export type SpeedSegment = { startIndex: number; endIndex: number; limitMph: number };

const KMH_PER_MPH = 1.609344;

export function kmhToMph(kmh: number): number {
  return Math.round(kmh / KMH_PER_MPH);
}

/** Merges consecutive edges with the same limit; edges with no known limit are dropped. */
export function segmentsFromEdges(edges: { speed_limit?: number; begin_shape_index: number; end_shape_index: number }[]): SpeedSegment[] {
  const out: SpeedSegment[] = [];
  for (const e of edges) {
    if (!e.speed_limit || e.speed_limit <= 0) continue;
    const limitMph = kmhToMph(e.speed_limit);
    const last = out[out.length - 1];
    if (last && last.limitMph === limitMph && last.endIndex === e.begin_shape_index) last.endIndex = e.end_shape_index;
    else out.push({ startIndex: e.begin_shape_index, endIndex: e.end_shape_index, limitMph });
  }
  return out;
}

export async function fetchSpeedLimits(encodedShape: string): Promise<SpeedSegment[]> {
  try {
    const res = await fetch(`${VALHALLA_URL}/trace_attributes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        encoded_polyline: encodedShape,
        shape_format: 'polyline6',
        costing: 'auto',
        shape_match: 'edge_walk',
        filters: { attributes: ['edge.speed_limit', 'edge.begin_shape_index', 'edge.end_shape_index'], action: 'include' },
      }),
    });
    if (!res.ok) return [];
    const body = await res.json();
    return segmentsFromEdges(body.edges ?? []);
  } catch {
    return [];
  }
}

export function limitAtShapeIndex(segments: SpeedSegment[], index: number): number | null {
  const seg = segments.find(s => index >= s.startIndex && index < s.endIndex);
  return seg ? seg.limitMph : null;
}

/** The route-geometry vertex nearest the position, searched only within [from, to] — the
 * stretch between the last reached maneuver and the next — so a route that doubles back
 * can't make the match jump to an unrelated part of the trip. */
export function nearestShapeIndex(
  coordinates: [number, number][],
  position: { lat: number; lon: number },
  from: number,
  to: number,
): number {
  const lo = Math.max(0, Math.min(from, coordinates.length - 1));
  const hi = Math.max(lo, Math.min(to, coordinates.length - 1));
  let best = lo;
  let bestD = Infinity;
  const cosLat = Math.cos((position.lat * Math.PI) / 180);
  for (let i = lo; i <= hi; i++) {
    const dLon = (coordinates[i][0] - position.lon) * cosLat;
    const dLat = coordinates[i][1] - position.lat;
    const d = dLon * dLon + dLat * dLat;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
