import { tripSummary } from './tripSummary';

describe('tripSummary', () => {
  it('computes distance, duration and average speed', () => {
    const s = tripSummary(16093.44, 0, 30 * 60000); // 10 miles in 30 minutes
    expect(s.distanceKm).toBeCloseTo(16.09, 1);
    expect(s.durationMin).toBe(30);
    expect(s.avgMph).toBeCloseTo(20, 0);
  });

  it('gives no average for trivial trips and never goes negative', () => {
    expect(tripSummary(50, 0, 20_000).avgMph).toBeNull();
    const s = tripSummary(-5, 100, 50);
    expect(s.distanceKm).toBe(0);
    expect(s.durationMin).toBe(0);
  });
});
