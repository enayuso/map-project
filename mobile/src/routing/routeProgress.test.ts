import {
  shapeIndexAtAlong,
  bearingBetween,
  buildRouteGeometry,
  INITIAL_PROGRESS,
  matchForward,
  stepProgress,
  tripMetrics,
  type Fix,
  type LonLat,
  type OffRouteParams,
  type ProgressState,
  type StepResult,
} from './routeProgress';
import santaElena from './__fixtures__/santaElena.json';
import belizeCity from './__fixtures__/belizeCityCross.json';

// Real Valhalla routes (saved from the live service) — see __fixtures__.
const SE = { coords: santaElena.coordinates as LonLat[], maneuvers: santaElena.maneuvers };
const BC = { coords: belizeCity.coordinates as LonLat[], maneuvers: belizeCity.maneuvers };

const CAR: OffRouteParams = { toleranceM: 50, misses: 10, minOffMs: 4000, arrivalM: 20 };
const WALK: OffRouteParams = { toleranceM: 20, misses: 10, minOffMs: 4000, arrivalM: 15 };

const M_LAT = 110540;
const M_LON = 111320;

/** Positions along a polyline every `stepM` metres. */
function sample(coords: LonLat[], stepM: number): LonLat[] {
  const g = buildRouteGeometry(coords);
  const out: LonLat[] = [];
  let seg = 0;
  for (let d = 0; d <= g.totalM; d += stepM) {
    while (seg < coords.length - 2 && g.cumM[seg + 1] < d) seg++;
    const span = g.cumM[seg + 1] - g.cumM[seg];
    const t = span === 0 ? 0 : (d - g.cumM[seg]) / span;
    out.push([coords[seg][0] + t * (coords[seg + 1][0] - coords[seg][0]), coords[seg][1] + t * (coords[seg + 1][1] - coords[seg][1])]);
  }
  out.push(coords[coords.length - 1]);
  return out;
}

const offset = ([lon, lat]: LonLat, eastM: number, northM: number): LonLat => [
  lon + eastM / (M_LON * Math.cos((lat * Math.PI) / 180)),
  lat + northM / M_LAT,
];

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drive(coords: LonLat[], params: OffRouteParams, fixOf: (p: LonLat, i: number) => Fix) {
  const g = buildRouteGeometry(coords);
  let state: ProgressState = INITIAL_PROGRESS;
  const results: StepResult[] = [];
  sample(coords, 10).forEach((p, i) => {
    const r = stepProgress(state, g, fixOf(p, i), params);
    state = r.state;
    results.push(r);
  });
  return { g, state, results };
}

const fixAt = (p: LonLat, i: number, extra: Partial<Fix> = {}): Fix => ({ lat: p[1], lon: p[0], accuracyM: 5, speedMps: 8, timeMs: i * 1000, ...extra });

describe('route geometry', () => {
  it("measures the saved Valhalla routes to within 3% of Valhalla's own length", () => {
    expect(Math.abs(buildRouteGeometry(SE.coords).totalM / 1000 - santaElena.summary.lengthKm) / santaElena.summary.lengthKm).toBeLessThan(0.03);
    expect(Math.abs(buildRouteGeometry(BC.coords).totalM / 1000 - belizeCity.summary.lengthKm) / belizeCity.summary.lengthKm).toBeLessThan(0.03);
  });
});

describe('driving a real route', () => {
  it('makes monotonic progress, stays on route, and never asks for a reroute', () => {
    const { state, results, g } = drive(SE.coords, CAR, (p, i) => fixAt(p, i));
    expect(results.every(r => r.onRoute && !r.needsReroute)).toBe(true);
    let last = -1;
    for (const r of results) {
      expect(r.state.alongM).toBeGreaterThanOrEqual(last);
      last = r.state.alongM;
    }
    expect(state.alongM).toBeGreaterThan(g.totalM - 15);
  });

  it('survives +-15 m GPS jitter without ever asking for a reroute (cars and walkers)', () => {
    for (const params of [CAR, WALK]) {
      const rand = rng(42);
      const { results } = drive(BC.coords, params, (p, i) => {
        const [lon, lat] = offset(p, (rand() - 0.5) * 30, (rand() - 0.5) * 30);
        return fixAt([lon, lat], i, { accuracyM: 15 });
      });
      expect(results.some(r => r.needsReroute)).toBe(false);
    }
  });

  it('shrinks remaining time smoothly (never increases) and distance to the next turn counts down along the road', () => {
    const g = buildRouteGeometry(SE.coords);
    let lastTime = Infinity;
    let lastDist = Infinity;
    for (let along = 0; along <= g.totalM; along += 5) {
      const m = tripMetrics(g, SE.maneuvers, along, 30);
      expect(m.remainingDurationSec).toBeLessThanOrEqual(lastTime + 1e-6);
      expect(m.remainingDistanceM).toBeLessThanOrEqual(lastDist + 1e-6);
      lastTime = m.remainingDurationSec;
      lastDist = m.remainingDistanceM;
    }
    const start = tripMetrics(g, SE.maneuvers, 0, 30);
    expect(start.remainingDurationSec).toBeCloseTo(santaElena.summary.timeSec, -1);
    expect(tripMetrics(g, SE.maneuvers, g.totalM, 30).remainingDurationSec).toBeCloseTo(0, 5);
  });

  it('advances the upcoming maneuver exactly once per turn, in order', () => {
    const g = buildRouteGeometry(SE.coords);
    const seen: number[] = [];
    for (let along = 0; along <= g.totalM; along += 2) {
      const m = tripMetrics(g, SE.maneuvers, along, 30);
      if (m.upcomingIndex !== null && seen[seen.length - 1] !== m.upcomingIndex) seen.push(m.upcomingIndex);
    }
    expect(seen).toEqual(seen.slice().sort((a, b) => a - b));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen[0]).toBe(1);
  });
});

describe('off-route detection', () => {
  it('flags a real wrong turn (100 m off the route, moving) within the time window', () => {
    const pts = sample(SE.coords, 10);
    const g = buildRouteGeometry(SE.coords);
    let state: ProgressState = INITIAL_PROGRESS;
    let flaggedAt = -1;
    // 20 fixes on route, then wander 120 m north of the road.
    pts.slice(0, 20).forEach((p, i) => (state = stepProgress(state, g, fixAt(p, i), CAR).state));
    const turnPoint = pts[19];
    for (let k = 1; k <= 20; k++) {
      const p = offset(turnPoint, 0, 12 * k); // ~43 km/h onto a side road
      const r = stepProgress(state, g, fixAt(p, 19 + k), CAR);
      state = r.state;
      if (r.needsReroute && flaggedAt < 0) flaggedAt = k;
    }
    expect(flaggedAt).toBeGreaterThan(0);
    expect(flaggedAt).toBeLessThanOrEqual(11); // roughly 10 s after leaving the road
  });

  it('does not flag before the minimum off-route time has passed, even with many bad fixes in a burst', () => {
    const g = buildRouteGeometry(SE.coords);
    let state = stepProgress(INITIAL_PROGRESS, g, fixAt(SE.coords[0], 0), CAR).state;
    let any = false;
    for (let k = 0; k < 15; k++) {
      // 15 off-route fixes all within 1.5 s (a delayed GPS burst)
      const r = stepProgress(state, g, { ...fixAt(offset(SE.coords[0], 0, 300), 1), timeMs: 1000 + k * 100 }, CAR);
      state = r.state;
      any = any || r.needsReroute;
    }
    expect(any).toBe(false);
  });

  it('reroutes from a distant starting position and suppresses reroutes near arrival', () => {
    const g = buildRouteGeometry(SE.coords);
    let state: ProgressState = INITIAL_PROGRESS;
    let flagged = false;
    for (let i = 0; i < 30; i++) {
      const r = stepProgress(state, g, fixAt(offset(SE.coords[0], 0, 500), i), CAR);
      state = r.state;
      flagged = flagged || r.needsReroute;
    }
    expect(flagged).toBe(true);
    expect(state.everOnRoute).toBe(false);
    flagged = false;

    // On route all the way to ~25 m from the end, then drifting away from the final stretch.
    const pts = sample(SE.coords, 10);
    state = INITIAL_PROGRESS;
    pts.forEach((p, i) => {
      if (buildRouteGeometry(SE.coords).totalM - i * 10 > 25) state = stepProgress(state, g, fixAt(p, i), CAR).state;
    });
    for (let k = 0; k < 20; k++) {
      const r = stepProgress(state, g, fixAt(offset(SE.coords[SE.coords.length - 1], 0, 150), 100 + k), CAR);
      state = r.state;
      flagged = flagged || r.needsReroute;
    }
    expect(flagged).toBe(false);
  });

  it('widens the tolerance for poor fixes and ignores hopelessly vague ones', () => {
    const g = buildRouteGeometry(SE.coords);
    const start = stepProgress(INITIAL_PROGRESS, g, fixAt(SE.coords[0], 0), WALK).state;
    // 30 m off the road with 40 m accuracy -> inside 1.5 x accuracy: still "on route"
    const r = stepProgress(start, g, fixAt(offset(SE.coords[0], 30, 0), 1, { accuracyM: 40 }), WALK);
    expect(r.onRoute).toBe(true);
    // 500 m accuracy: ignored entirely
    const vague = stepProgress(start, g, fixAt(offset(SE.coords[0], 0, 400), 2, { accuracyM: 500 }), WALK);
    expect(vague.state).toBe(start);
  });

  it('accepts a jump ahead after a GPS gap instead of calling it off-route', () => {
    const g = buildRouteGeometry(SE.coords);
    const pts = sample(SE.coords, 10);
    let state = stepProgress(INITIAL_PROGRESS, g, fixAt(pts[0], 0), CAR).state;
    const ahead = pts[Math.min(pts.length - 3, 150)];
    const r = stepProgress(state, g, fixAt(ahead, 1), CAR);
    expect(r.onRoute).toBe(true);
    expect(r.state.alongM).toBeGreaterThan(500);
  });
});

describe('routes that double back', () => {
  it('keeps progress monotonic and picks the return leg on the way back', () => {
    // Out 300 m east, then straight back west along the same road (a U-turn route).
    const out: LonLat[] = [[-88.2, 17.5], offset([-88.2, 17.5], 300, 0)];
    const back: LonLat[] = [out[1], [-88.2, 17.5]];
    const coords: LonLat[] = [...out, ...back.slice(1)];
    const g = buildRouteGeometry(coords);
    let state = INITIAL_PROGRESS;
    let last = -1;
    for (const p of sample(coords, 10)) {
      const r = stepProgress(state, g, fixAt(p, 0), CAR);
      state = r.state;
      expect(r.state.alongM).toBeGreaterThanOrEqual(last);
      last = r.state.alongM;
    }
    expect(state.alongM).toBeGreaterThan(g.totalM - 15); // ended at the finish, not stuck on the outbound leg
  });
});

describe('shapeIndexAtAlong', () => {
  it('maps a distance along the route to the vertex it falls after', () => {
    const g = buildRouteGeometry(SE.coords);
    expect(shapeIndexAtAlong(g, 0)).toBe(0);
    expect(shapeIndexAtAlong(g, g.cumM[10] + 0.1)).toBe(10);
    expect(shapeIndexAtAlong(g, g.cumM[10] - 0.1)).toBe(9);
    expect(shapeIndexAtAlong(g, g.totalM + 50)).toBe(SE.coords.length - 1);
  });
});

describe('matchForward / bearing', () => {
  it('matches a point on the route to ~0 m and reports distance along it', () => {
    const g = buildRouteGeometry(SE.coords);
    const mid = SE.coords[40];
    const m = matchForward(g, { lat: mid[1], lon: mid[0] }, 0, Infinity)!;
    expect(m.distM).toBeLessThan(0.5);
    expect(m.alongM).toBeCloseTo(g.cumM[40], 0);
  });

  it('computes compass bearings and refuses to guess for tiny moves', () => {
    expect(bearingBetween({ lat: 17.5, lon: -88.2 }, { lat: 17.501, lon: -88.2 })).toBeCloseTo(0, 0);
    expect(bearingBetween({ lat: 17.5, lon: -88.2 }, { lat: 17.5, lon: -88.199 })).toBeCloseTo(90, 0);
    expect(bearingBetween({ lat: 17.5, lon: -88.2 }, { lat: 17.499, lon: -88.2 })).toBeCloseTo(180, 0);
    expect(bearingBetween({ lat: 17.5, lon: -88.2 }, { lat: 17.5, lon: -88.2000001 })).toBeNull();
  });
});
