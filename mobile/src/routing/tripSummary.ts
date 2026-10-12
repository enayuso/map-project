/**
 * End-of-trip numbers shown on arrival (Kakao Navi and Naver Map show a trip summary too):
 * distance driven along the route, elapsed time and the average speed. Pure so it can be tested.
 */
export type TripSummary = { distanceKm: number; durationMin: number; avgMph: number | null };

const MPH_PER_KMH = 0.621371;

export function tripSummary(alongM: number, startedAtMs: number, endedAtMs: number): TripSummary {
  const distanceKm = Math.max(0, alongM) / 1000;
  const durationMin = Math.max(0, endedAtMs - startedAtMs) / 60000;
  // Under a minute or a few metres the average is meaningless noise.
  const avgMph = durationMin >= 1 && distanceKm >= 0.1 ? (distanceKm / (durationMin / 60)) * MPH_PER_KMH : null;
  return { distanceKm, durationMin, avgMph };
}
