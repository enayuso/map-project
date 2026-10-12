import { ARRIVAL_GRACE_MS, baseIntervalMs, desiredIntervalMs, nextStationarySince, STATIONARY_AFTER_MS } from './navPowerPolicy';

describe('navigation power policy', () => {
  it('uses 1 s fixes driving and 2 s on foot or bike', () => {
    expect(baseIntervalMs('auto')).toBe(1000);
    expect(baseIntervalMs('pedestrian')).toBe(2000);
    expect(baseIntervalMs('bicycle')).toBe(2000);
  });

  it('backs off to 5 s only after 30 s standing still, and snaps back when moving', () => {
    let since: number | null = null;
    since = nextStationarySince(since, 0.1, 1000);
    expect(since).toBe(1000);
    expect(desiredIntervalMs('auto', since, 1000 + STATIONARY_AFTER_MS - 1)).toBe(1000);
    expect(desiredIntervalMs('auto', since, 1000 + STATIONARY_AFTER_MS)).toBe(5000);
    since = nextStationarySince(since, 8, 40_000); // moving again
    expect(since).toBeNull();
    expect(desiredIntervalMs('auto', since, 40_000)).toBe(1000);
  });

  it('keeps the original stationary start while still stopped, and never treats unknown speed as stopped', () => {
    expect(nextStationarySince(500, 0.2, 9000)).toBe(500);
    expect(nextStationarySince(null, null, 9000)).toBeNull();
    expect(nextStationarySince(500, null, 9000)).toBeNull();
  });

  it('gives a few minutes of grace after arrival', () => {
    expect(ARRIVAL_GRACE_MS).toBeGreaterThanOrEqual(60_000);
    expect(ARRIVAL_GRACE_MS).toBeLessThanOrEqual(600_000);
  });
});
