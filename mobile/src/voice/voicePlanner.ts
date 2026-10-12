/**
 * Decides *what to say and when* during navigation — pure, so it's testable
 * without a device. The hook (useVoiceGuidance.ts) feeds it the live state
 * and speaks whatever it returns.
 *
 * Wording comes from Valhalla's own `verbal_*` fields (already phrased for
 * speech, and localized when the route was requested with a `language`),
 * not from the on-screen instruction text. Per maneuver there are up to two
 * announcements: a "far" heads-up ("In 500 meters, turn right onto X") and a
 * "near" one just before the turn (Valhalla's pre-transition instruction).
 * Thresholds depend on travel mode — driving needs hundreds of metres,
 * walking only tens — and come from the remote config.
 */
import type { Costing, RouteManeuver } from '../routing/api';
import { translate } from '../i18n/translate';

export type Announcement = { key: string; text: string };

export type PlannerInput = {
  maneuvers: RouteManeuver[];
  /** Index of the maneuver being counted down to (route.maneuvers[upcomingIndex]). */
  upcomingIndex: number;
  distanceToManeuverM: number;
  costing: Costing;
  thresholds: { driveFarM: number; driveNearM: number; walkFarM: number; walkNearM: number };
  /** Keys already spoken this trip (the hook owns this set). */
  spoken: ReadonlySet<string>;
};

/** Metres → a spoken distance, rounded the way people say it. */
export function spokenDistance(meters: number): string {
  if (meters >= 950) {
    const km = Math.round(meters / 100) / 10;
    return km === 1 ? translate('1 kilometer') : translate('{n} kilometers', { n: String(km).replace(/\.0$/, '') });
  }
  const rounded = meters >= 150 ? Math.round(meters / 50) * 50 : Math.round(meters / 10) * 10;
  return translate('{n} meters', { n: rounded });
}

const ARRIVAL_TYPES = new Set([4, 5, 6]);

function nearText(m: RouteManeuver): string {
  return m.verbalPre || m.instruction;
}

function farText(m: RouteManeuver, distanceM: number): string {
  const body = m.verbalAlert || m.verbalPre || m.instruction;
  return translate('In {distance}, {instruction}', { distance: spokenDistance(distanceM), instruction: lowerFirst(body) });
}

// "Turn right…" reads fine after "In 500 meters,"; lowercase the first letter so the
// sentence flows (Spanish too: "En 500 metros, gire a la derecha…").
function lowerFirst(s: string): string {
  return s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/** The trip's opening line (spoken once when navigation starts). */
export function openingAnnouncement(maneuvers: RouteManeuver[]): Announcement | null {
  const first = maneuvers[0];
  if (!first) return null;
  const text = first.verbalPre || first.instruction;
  return text ? { key: 'open', text } : null;
}

export function planAnnouncements(input: PlannerInput): Announcement[] {
  const { maneuvers, upcomingIndex, distanceToManeuverM, costing, thresholds, spoken } = input;
  const m = maneuvers[upcomingIndex];
  if (!m) return [];
  const far = costing === 'auto' ? thresholds.driveFarM : thresholds.walkFarM;
  const near = costing === 'auto' ? thresholds.driveNearM : thresholds.walkNearM;
  const out: Announcement[] = [];

  // Close enough for the immediate instruction: speak it, and treat the heads-up as
  // done too so it never fires late right after (e.g. a short block between turns).
  if (distanceToManeuverM <= near) {
    const key = `near:${upcomingIndex}`;
    if (!spoken.has(key)) out.push({ key, text: nearText(m) });
    return out;
  }
  // Heads-up: only once we're within `far` and the turn isn't already so close that
  // "in X meters" would be a lie; the arrival maneuver gets just its near line.
  if (distanceToManeuverM <= far && !ARRIVAL_TYPES.has(m.type)) {
    const key = `far:${upcomingIndex}`;
    if (!spoken.has(key) && !spoken.has(`near:${upcomingIndex}`)) {
      out.push({ key, text: farText(m, distanceToManeuverM) });
    }
  }
  return out;
}
