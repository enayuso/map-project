/**
 * Route progress, off-route detection and trip metrics — pure geometry, no React.
 *
 * Replaces the old "straight-line distance to the next maneuver point" model
 * (navigation.ts) with real distance-along-the-route, so that:
 *   - the next turn and its distance are measured along the road, not as the crow flies;
 *   - remaining distance and time shrink smoothly while driving;
 *   - arrival means "close to the end of the route", not "ran out of maneuvers";
 *   - a wrong turn is *detected* (and a reroute can be requested).
 *
 * Off-route rule, adapted from Organic Maps' open-source routing session
 * (libs/routing/routing_session.cpp + routing_settings.cpp, read 2026-10-12):
 * match each fix to the route; a fix farther than a per-mode tolerance counts as a
 * "miss" (two misses if the user is actually moving, one if stationary); more than
 * `misses` accumulated misses means rebuild. Organic Maps' tolerances are 50 m by
 * car, 30 m by bicycle, 20 m on foot, and its finish tolerance 20 m (car) / 15 m
 * (foot, bike); those are our defaults (console-configurable). We additionally
 * widen the tolerance to 1.5x the fix's reported accuracy and require a minimum
 * elapsed time, so a burst of delayed fixes can't trigger a reroute.
 *
 * Distances use a local equirectangular approximation — exact enough (well under
 * a metre) at the scale of a route, and far cheaper than haversine per segment.
 */

export type LonLat = [number, number];

const M_PER_DEG_LAT = 110540;
const M_PER_DEG_LON_EQ = 111320;

export type RouteGeometry = {
  coords: LonLat[];
  /** Distance along the route (m) at each vertex; cumM[0] = 0. */
  cumM: number[];
  totalM: number;
};

function segmentLengthM(a: LonLat, b: LonLat): number {
  const cosLat = Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
  const dx = (b[0] - a[0]) * M_PER_DEG_LON_EQ * cosLat;
  const dy = (b[1] - a[1]) * M_PER_DEG_LAT;
  return Math.sqrt(dx * dx + dy * dy);
}

export function buildRouteGeometry(coords: LonLat[]): RouteGeometry {
  const cumM = [0];
  for (let i = 1; i < coords.length; i++) cumM.push(cumM[i - 1] + segmentLengthM(coords[i - 1], coords[i]));
  return { coords, cumM, totalM: cumM[cumM.length - 1] ?? 0 };
}

/** Index of the last route vertex at or before `alongM` (for looking up per-shape data such as speed limits). */
export function shapeIndexAtAlong(g: RouteGeometry, alongM: number): number {
  if (alongM <= 0) return 0;
  if (alongM >= g.totalM) return g.coords.length - 1;
  let lo = 0;
  let hi = g.cumM.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.cumM[mid] <= alongM) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export type Match = { alongM: number; distM: number };

/** Projects `p` onto segment i of the route. */
function projectOnSegment(g: RouteGeometry, i: number, lat: number, lon: number): Match {
  const a = g.coords[i];
  const b = g.coords[i + 1];
  const cosLat = Math.cos(lat * (Math.PI / 180));
  // Local planar metres relative to `a`.
  const bx = (b[0] - a[0]) * M_PER_DEG_LON_EQ * cosLat;
  const by = (b[1] - a[1]) * M_PER_DEG_LAT;
  const px = (lon - a[0]) * M_PER_DEG_LON_EQ * cosLat;
  const py = (lat - a[1]) * M_PER_DEG_LAT;
  const len2 = bx * bx + by * by;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / len2));
  const dx = px - t * bx;
  const dy = py - t * by;
  return { alongM: g.cumM[i] + t * (g.cumM[i + 1] - g.cumM[i]), distM: Math.sqrt(dx * dx + dy * dy) };
}

/** First segment index whose end is at or beyond `alongM` (binary search). */
function firstSegmentEndingAfter(g: RouteGeometry, alongM: number): number {
  let lo = 0;
  let hi = g.coords.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (g.cumM[mid + 1] >= alongM) hi = mid;
    else lo = mid + 1;
  }
  return Math.max(0, lo);
}

// How far back along the route a fix may match (GPS noise / a brief stop and nudge back).
// Matching only forward (plus this slack) is what keeps progress monotonic on routes that
// pass the same place twice or double back on themselves.
const BACKWARD_SLACK_M = 50;

/**
 * Best match for `p` among segments from (fromAlongM - slack) up to `windowM` ahead.
 * Pass windowM = Infinity to search the whole rest of the route.
 */
export function matchForward(g: RouteGeometry, p: { lat: number; lon: number }, fromAlongM: number, windowM: number): Match | null {
  if (g.coords.length < 2) return null;
  let best: Match | null = null;
  const start = firstSegmentEndingAfter(g, fromAlongM - BACKWARD_SLACK_M);
  for (let i = start; i < g.coords.length - 1; i++) {
    if (g.cumM[i] > fromAlongM + windowM) break;
    const m = projectOnSegment(g, i, p.lat, p.lon);
    // A long segment can span the user's position *and* places well behind it (the outbound
    // leg of a U-turn route): only matches that are not behind our progress count.
    if (m.alongM < fromAlongM - BACKWARD_SLACK_M) continue;
    if (best === null || m.distM < best.distM - 1e-9) best = m;
  }
  return best;
}

export type ProgressState = {
  /** Furthest distance along the route (m) the user has reached; never decreases. */
  alongM: number;
  /** Off-route "miss" counter (see header). */
  misses: number;
  /** Time (ms) of the first fix in the current off-route streak, or null when on route. */
  offSinceMs: number | null;
  /** True once at least one fix has matched the route — a trip that never touched its route is never rerouted. */
  everOnRoute: boolean;
};

export const INITIAL_PROGRESS: ProgressState = { alongM: 0, misses: 0, offSinceMs: null, everOnRoute: false };

export type Fix = {
  lat: number;
  lon: number;
  accuracyM?: number | null;
  speedMps?: number | null;
  timeMs: number;
};

export type OffRouteParams = {
  /** Base tolerance (m) for this travel mode. */
  toleranceM: number;
  /** Rebuild once the miss counter exceeds this. */
  misses: number;
  /** ...and the off-route streak has lasted at least this long (ms). */
  minOffMs: number;
  /** Within this distance (m) of the end, never ask for a reroute (about to arrive). */
  arrivalM: number;
};

export type StepResult = {
  state: ProgressState;
  /** Distance (m) from the route for this fix (Infinity if the fix was ignored). */
  distFromRouteM: number;
  onRoute: boolean;
  needsReroute: boolean;
};

const MIN_MOVING_SPEED_MPS = 3 / 3.6; // Organic Maps: 3 km/h
const IGNORE_ACCURACY_M = 100; // a fix this vague says nothing about where we are
const SEARCH_WINDOW_M = 600;

export function stepProgress(state: ProgressState, g: RouteGeometry, fix: Fix, params: OffRouteParams): StepResult {
  if (fix.accuracyM != null && fix.accuracyM > IGNORE_ACCURACY_M) {
    return { state, distFromRouteM: Infinity, onRoute: true, needsReroute: false };
  }
  const tol = Math.max(params.toleranceM, 1.5 * (fix.accuracyM ?? 0));

  let m = matchForward(g, fix, state.alongM, SEARCH_WINDOW_M);
  if (m === null || m.distM > tol) {
    // Maybe we skipped ahead (a GPS gap): look at the whole rest of the route before giving up.
    const far = matchForward(g, fix, state.alongM, Infinity);
    if (far !== null && (m === null || far.distM < m.distM)) m = far;
  }

  if (m !== null && m.distM <= tol) {
    return {
      state: { alongM: Math.max(state.alongM, m.alongM), misses: 0, offSinceMs: null, everOnRoute: true },
      distFromRouteM: m.distM,
      onRoute: true,
      needsReroute: false,
    };
  }

  const moving = fix.speedMps != null && fix.speedMps >= MIN_MOVING_SPEED_MPS;
  const next: ProgressState = {
    ...state,
    misses: state.misses + (moving ? 2 : 1),
    offSinceMs: state.offSinceMs ?? fix.timeMs,
  };
  const nearEnd = g.totalM - state.alongM <= params.arrivalM * 2;
  const needsReroute =
    state.everOnRoute && !nearEnd && next.misses > params.misses && fix.timeMs - (next.offSinceMs ?? fix.timeMs) >= params.minOffMs;
  return { state: next, distFromRouteM: m?.distM ?? Infinity, onRoute: false, needsReroute };
}

// ---- Trip metrics -------------------------------------------------------------------

export type ManeuverLite = { beginShapeIndex: number; durationSec: number };

export type TripMetrics = {
  remainingDistanceM: number;
  remainingDurationSec: number;
  /** Index into maneuvers of the next maneuver still ahead, or null if none are left. */
  upcomingIndex: number | null;
  distanceToUpcomingM: number | null;
};

/**
 * `advanceM`: a maneuver counts as reached this many metres before its point
 * (so the banner flips to the next turn just before you make this one).
 */
export function tripMetrics(g: RouteGeometry, maneuvers: ManeuverLite[], alongM: number, advanceM: number): TripMetrics {
  const mCum = maneuvers.map(m => g.cumM[Math.min(m.beginShapeIndex, g.cumM.length - 1)]);
  let upcomingIndex: number | null = null;
  for (let k = 1; k < maneuvers.length; k++) {
    if (alongM < mCum[k] - advanceM) {
      upcomingIndex = k;
      break;
    }
  }

  // Time left: the unfinished share of the current maneuver plus all later ones.
  const current = upcomingIndex === null ? maneuvers.length - 1 : upcomingIndex - 1;
  let durationSec = 0;
  for (let k = current + 1; k < maneuvers.length; k++) durationSec += maneuvers[k].durationSec;
  if (current >= 0 && current < maneuvers.length) {
    const start = mCum[current];
    const end = current + 1 < maneuvers.length ? mCum[current + 1] : g.totalM;
    const span = end - start;
    const fractionLeft = span > 0 ? Math.max(0, Math.min(1, (end - alongM) / span)) : 0;
    durationSec += maneuvers[current].durationSec * fractionLeft;
  }

  return {
    remainingDistanceM: Math.max(0, g.totalM - alongM),
    remainingDurationSec: durationSec,
    upcomingIndex,
    distanceToUpcomingM: upcomingIndex === null ? null : Math.max(0, mCum[upcomingIndex] - alongM),
  };
}

/** Compass bearing (degrees clockwise from north) from fix a to fix b, or null if they are too close to tell. */
export function bearingBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }, minMeters = 5): number | null {
  const cosLat = Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const dx = (b.lon - a.lon) * M_PER_DEG_LON_EQ * cosLat;
  const dy = (b.lat - a.lat) * M_PER_DEG_LAT;
  if (Math.sqrt(dx * dx + dy * dy) < minMeters) return null;
  return (Math.atan2(dx, dy) * (180 / Math.PI) + 360) % 360;
}
