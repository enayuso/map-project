export const MAX_LOCATION_FIX_ERROR_M = 100;
const MAX_LOCATION_FIX_AGE_MS = 30_000;

export function hasUsableLocationAccuracy(accuracyM: number | null | undefined): boolean {
  return accuracyM != null && accuracyM >= 0 && accuracyM <= MAX_LOCATION_FIX_ERROR_M;
}

export function locationFixLifetimeMs(
  timeMs: number | undefined,
  accuracyM: number | null | undefined,
  nowMs = Date.now(),
): number {
  if (timeMs === undefined || (accuracyM != null && !hasUsableLocationAccuracy(accuracyM))) return 0;
  const age = nowMs - Math.floor(timeMs);
  return age >= 0 && age < MAX_LOCATION_FIX_AGE_MS ? MAX_LOCATION_FIX_AGE_MS - age : 0;
}
