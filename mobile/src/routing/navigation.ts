/**
 * Turn-by-turn live navigation logic: given the user's current position and
 * an active route, figures out which maneuver is "next," how far away it
 * is, and when to advance to the following one. No map-matching — distance
 * is straight-line (haversine) from the live GPS fix to the upcoming
 * maneuver's start coordinate, not distance-along-the-road. That's a
 * deliberate v1 simplification (see mobile/README.md): close enough for a
 * "turn in 300m" banner, not precise enough for real off-route detection,
 * which this doesn't attempt.
 */

import type { IconName } from '../ui/Icon';
import type { Costing, RouteManeuver, RouteResult } from './api';

/** Once you're this close to a maneuver's start coordinate, consider it
 * "reached" and advance to counting down to the next one. 30m comfortably
 * covers normal GPS drift without skipping a maneuver early. */
export const MANEUVER_ARRIVAL_THRESHOLD_KM = 0.03;

export const COSTING_ICONS: Record<Costing, IconName> = {
  auto: 'car',
  pedestrian: 'person-walking',
  bicycle: 'bike',
};

export const COSTING_LABELS: Record<Costing, string> = {
  auto: 'Drive',
  pedestrian: 'Walk',
  bicycle: 'Bike',
};

// Valhalla maneuver types. Unlisted types use direction of travel.
const MANEUVER_ICONS: Partial<Record<number, IconName>> = {
  1: 'navigation',
  2: 'navigation',
  3: 'navigation',
  4: 'flag-triangle-right',
  5: 'flag-triangle-right',
  6: 'flag-triangle-right',
  9: 'arrow-up-right',
  10: 'corner-up-right',
  11: 'corner-up-right',
  12: 'redo-2',
  13: 'undo-2',
  14: 'corner-up-left',
  15: 'corner-up-left',
  16: 'arrow-up-left',
  18: 'corner-up-right',
  19: 'corner-up-left',
  20: 'corner-up-right',
  21: 'corner-up-left',
  23: 'arrow-up-right',
  24: 'arrow-up-left',
  26: 'rotate-cw',
  27: 'rotate-cw',
  28: 'ship',
};

export function maneuverIcon(type: number): IconName {
  return MANEUVER_ICONS[type] ?? 'arrow-up';
}

const MANEUVER_SYSTEM_SYMBOLS: Partial<Record<IconName, string>> = {
  navigation: 'location',
  'flag-triangle-right': 'flag.checkered',
  'arrow-up-right': 'arrow.up.right',
  'arrow-up-left': 'arrow.up.left',
  'corner-up-right': 'arrow.turn.up.right',
  'corner-up-left': 'arrow.turn.up.left',
  'rotate-cw': 'arrow.clockwise',
  'redo-2': 'arrow.uturn.right',
  'undo-2': 'arrow.uturn.left',
  ship: 'ferry',
};

export function maneuverSystemSymbol(type: number): string {
  return MANEUVER_SYSTEM_SYMBOLS[maneuverIcon(type)] ?? 'arrow.up';
}

export type UpcomingManeuver = {
  /** Index into route.maneuvers of the maneuver being counted down to. */
  index: number;
  maneuver: RouteManeuver;
  distanceToManeuverKm: number;
};

/** Great-circle distance in km — duplicated from src/categories/categories.ts
 * rather than imported, since routing and categories are otherwise
 * independent leaf modules and this is a two-line formula. */
function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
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

/**
 * `currentManeuverIndex` is "the maneuver whose instruction you've already
 * acted on" — the upcoming one being counted down to is always the next
 * index. Returns null once there's nothing left to count down to (you've
 * advanced past the final maneuver, i.e. arrived).
 */
export function getUpcomingManeuver(
  route: RouteResult,
  currentManeuverIndex: number,
  position: { lat: number; lon: number },
): UpcomingManeuver | null {
  const nextIndex = currentManeuverIndex + 1;
  const maneuver = route.maneuvers[nextIndex];
  if (!maneuver) return null;

  const [lon, lat] = route.geometry.coordinates[maneuver.beginShapeIndex];
  const distanceToManeuverKm = haversineKm(position, { lat, lon });
  return { index: nextIndex, maneuver, distanceToManeuverKm };
}

const METERS_PER_SECOND_TO_MPH = 2.2369362920544;

/**
 * The device's own GPS-derived speed (m/s, from `useCurrentPosition`'s
 * `coords.speed` — CoreLocation under the hood on iOS), converted to mph —
 * this app's live speedometer during navigation. mph, not km/h: confirmed
 * Belize itself posts speed limits and road signage in mph despite being
 * otherwise metric (a common holdover in former British territories) — the
 * live reading should match what's actually on the road signs, not what the
 * rest of this app's distance fields happen to use.
 *
 * Returns null for a genuinely unavailable reading — CoreLocation's own
 * documented convention is a negative value (typically -1) when speed can't
 * be determined (no recent fix, poor accuracy, a device that doesn't report
 * it), so this treats any negative input the same way rather than showing a
 * nonsense negative speed.
 */
export function gpsSpeedToMph(metersPerSecond: number | null | undefined): number | null {
  // NaN fails both checks above it (`NaN == null` and `NaN < 0` are both
  // false), so it needs its own guard — found in review: without this, a
  // malformed reading would render as the literal text "NaN mph" instead
  // of being hidden like any other unavailable reading.
  if (metersPerSecond == null || Number.isNaN(metersPerSecond) || metersPerSecond < 0) return null;
  return metersPerSecond * METERS_PER_SECOND_TO_MPH;
}

/** Sum of the not-yet-completed maneuvers' own lengths/times — a reasonable
 * approximation of what's left, updating in discrete steps as each maneuver
 * completes rather than continuously along the road (same v1 simplification
 * as the distance-to-next-turn calculation above). */
export function getRemainingTrip(
  route: RouteResult,
  currentManeuverIndex: number,
): { distanceKm: number; durationMin: number } {
  const remaining = route.maneuvers.slice(currentManeuverIndex + 1);
  return {
    distanceKm: remaining.reduce((sum, m) => sum + m.distanceKm, 0),
    durationMin: remaining.reduce((sum, m) => sum + m.durationSec, 0) / 60,
  };
}
