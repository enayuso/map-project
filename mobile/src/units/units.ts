/**
 * Distance units (km or miles). Belize signs speed in mph but distances are seen both ways, so the
 * user chooses — kilometers stay the default, as before. The active unit is module state (like the
 * active language) so plain formatting helpers can read it; UnitsProvider keeps it in sync and
 * re-renders the tree when it changes.
 */
export type Units = 'km' | 'mi';

const KM_PER_MILE = 1.609344;
const FEET_PER_KM = 3280.84;

let active: Units = 'km';

export function setActiveUnits(u: Units): void {
  active = u;
}

export function getActiveUnits(): Units {
  return active;
}

export function kmToMiles(km: number): number {
  return km / KM_PER_MILE;
}

/** Valhalla reports lengths in the unit it was asked for; always convert back to km internally. */
export function lengthToKm(length: number, tripUnits: string | undefined): number {
  return tripUnits === 'miles' ? length * KM_PER_MILE : length;
}

/**
 * "180 m" / "1.8 km", or "590 ft" / "1.1 mi" — short distances in metres/feet, rounded the way a
 * driver reads them (10 m / 10 ft steps), longer ones to one decimal.
 */
export function formatDistance(km: number, units: Units = active): string {
  if (units === 'mi') {
    const miles = kmToMiles(km);
    if (miles < 0.1) return `${Math.max(0, Math.round((km * FEET_PER_KM) / 10) * 10)} ft`;
    return `${miles.toFixed(1)} mi`;
  }
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

/** Whole-number variant for "N ahead" style labels. */
export function formatDistanceWhole(km: number, units: Units = active): string {
  return units === 'mi' ? `${Math.round(kmToMiles(km))} mi` : `${Math.round(km)} km`;
}
