/**
 * Spoken "you are over the speed limit" warning (Kakao Navi and Naver Map both warn by voice).
 * Pure state machine so the thresholds are testable: speaking too eagerly is worse than silence.
 *   - "over" means more than `marginMph` above the posted limit (GPS speed is noisy);
 *   - it must stay over for `sustainMs` (a brief surge down a hill shouldn't nag);
 *   - after warning, wait `cooldownMs` before warning again, and re-arm once back under the limit.
 */
export type SpeedWarnState = { overSinceMs: number | null; lastWarnMs: number | null };

export const INITIAL_SPEED_WARN: SpeedWarnState = { overSinceMs: null, lastWarnMs: null };

export type SpeedWarnParams = { marginMph: number; sustainMs: number; cooldownMs: number };

export const DEFAULT_SPEED_WARN: SpeedWarnParams = { marginMph: 5, sustainMs: 6000, cooldownMs: 90_000 };

export function stepSpeedWarning(
  state: SpeedWarnState,
  speedMph: number | null,
  limitMph: number | null,
  nowMs: number,
  p: SpeedWarnParams = DEFAULT_SPEED_WARN,
): { state: SpeedWarnState; warn: boolean } {
  // Unknown speed or limit: nothing to say, and forget any streak.
  if (speedMph === null || limitMph === null) return { state: { ...state, overSinceMs: null }, warn: false };

  if (speedMph <= limitMph) {
    // Back under the limit: re-arm (the cooldown no longer applies to the next speeding episode).
    return { state: { overSinceMs: null, lastWarnMs: null }, warn: false };
  }
  if (speedMph <= limitMph + p.marginMph) {
    return { state: { ...state, overSinceMs: null }, warn: false };
  }

  const overSinceMs = state.overSinceMs ?? nowMs;
  const sustained = nowMs - overSinceMs >= p.sustainMs;
  const cooledDown = state.lastWarnMs === null || nowMs - state.lastWarnMs >= p.cooldownMs;
  if (sustained && cooledDown) return { state: { overSinceMs, lastWarnMs: nowMs }, warn: true };
  return { state: { ...state, overSinceMs }, warn: false };
}
