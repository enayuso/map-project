/**
 * How often navigation needs GPS fixes, and when to stop asking altogether — the battery side of
 * background navigation (a foreground service plus 1 Hz GPS is the app's biggest drain).
 *   - driving needs about 1 Hz (turns come quickly at speed); walking/cycling about 0.5 Hz;
 *   - after ~30 s standing still (red light, parked, waiting) back off to every 5 s, and go back
 *     to full rate the moment movement resumes;
 *   - a few minutes after arrival, stop the service and the GPS even if the user never pressed End.
 * Not measurable on an emulator (no real battery or radios) — this is the principled reduction;
 * real-device battery numbers are still to be collected.
 */
import type { Costing } from './api';

export const STATIONARY_AFTER_MS = 30_000;
export const STATIONARY_SPEED_MPS = 0.5;
export const ARRIVAL_GRACE_MS = 180_000;

export function baseIntervalMs(costing: Costing): number {
  return costing === 'auto' ? 1000 : 2000;
}

/**
 * `stationarySinceMs`: when the speed first dropped below the stationary threshold (null while moving).
 * Unknown speed (null) never counts as stationary — better a little battery than a missed turn.
 */
export function desiredIntervalMs(costing: Costing, stationarySinceMs: number | null, nowMs: number): number {
  if (stationarySinceMs !== null && nowMs - stationarySinceMs >= STATIONARY_AFTER_MS) return 5000;
  return baseIntervalMs(costing);
}

/** Tracks "since when has the user been standing still" from successive speed readings. */
export function nextStationarySince(prev: number | null, speedMps: number | null, nowMs: number): number | null {
  if (speedMps === null || speedMps >= STATIONARY_SPEED_MPS) return null;
  return prev ?? nowMs;
}
