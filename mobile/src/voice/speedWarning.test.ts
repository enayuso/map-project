import { INITIAL_SPEED_WARN, stepSpeedWarning, type SpeedWarnState } from './speedWarning';

function run(samples: [number, number | null, number | null][]): number[] {
  let state: SpeedWarnState = INITIAL_SPEED_WARN;
  const warnedAt: number[] = [];
  for (const [t, speed, limit] of samples) {
    const r = stepSpeedWarning(state, speed, limit, t);
    state = r.state;
    if (r.warn) warnedAt.push(t);
  }
  return warnedAt;
}

describe('stepSpeedWarning', () => {
  it('never warns at or just above the limit', () => {
    expect(run([[0, 40, 40], [10000, 44, 40], [20000, 45, 40]])).toEqual([]);
  });

  it('warns once the speed has stayed over the margin for the sustain time', () => {
    expect(run([[0, 50, 40], [3000, 50, 40], [6000, 50, 40]])).toEqual([6000]);
  });

  it('does not warn for a brief surge', () => {
    expect(run([[0, 50, 40], [2000, 50, 40], [3000, 38, 40], [5000, 50, 40], [8000, 50, 40]])).toEqual([]);
  });

  it('waits for the cooldown while still speeding, then warns again', () => {
    const samples: [number, number, number][] = [];
    for (let t = 0; t <= 200_000; t += 5000) samples.push([t, 55, 40]);
    expect(run(samples)).toEqual([5000 * 2, 5000 * 2 + 90_000, 5000 * 2 + 180_000]);
  });

  it('re-arms after dropping back under the limit', () => {
    const w = run([[0, 55, 40], [6000, 55, 40], [10_000, 35, 40], [12_000, 55, 40], [18_000, 55, 40]]);
    expect(w).toEqual([6000, 18_000]);
  });

  it('is silent without a known speed or limit', () => {
    expect(run([[0, null, 40], [10_000, null, 40], [20_000, 60, null], [40_000, 60, null]])).toEqual([]);
  });
});
