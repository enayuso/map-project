/**
 * How stale a viewed live share is. The sharer's phone can lose signal, run out of battery or have
 * the app closed, and the server keeps the last position until the share expires — so the viewer
 * must be told how old the dot is instead of trusting a frozen marker.
 */
export const STALE_AFTER_MS = 3 * 60_000;

export type Freshness = { stale: boolean; key: 'now' | 'min' | 'hour'; n: number };

export function freshness(updatedAtIso: string, nowMs: number): Freshness {
  const t = Date.parse(updatedAtIso);
  const ageMs = Number.isFinite(t) ? Math.max(0, nowMs - t) : 0;
  const stale = ageMs >= STALE_AFTER_MS;
  const mins = Math.floor(ageMs / 60_000);
  if (mins < 1) return { stale, key: 'now', n: 0 };
  if (mins < 60) return { stale, key: 'min', n: mins };
  return { stale, key: 'hour', n: Math.floor(mins / 60) };
}
