import { openingAnnouncement, planAnnouncements, spokenDistance } from './voicePlanner';
import { setActiveLanguage } from '../i18n/translate';
import type { RouteManeuver } from '../routing/api';

const thresholds = { driveFarM: 500, driveNearM: 150, walkFarM: 80, walkNearM: 25 };

const man = (over: Partial<RouteManeuver>): RouteManeuver => ({
  instruction: 'Turn right onto Lakeview Street.',
  distanceKm: 0.2,
  durationSec: 20,
  type: 10,
  beginShapeIndex: 0,
  verbalAlert: 'Turn right onto Lakeview Street.',
  verbalPre: 'Turn right onto Lakeview Street.',
  ...over,
});

const maneuvers: RouteManeuver[] = [
  man({ type: 1, verbalAlert: undefined, verbalPre: 'Drive east on Banak Street. Then, in 100 meters, turn right onto Lakeview Street.' }),
  man({}),
  man({ type: 4, instruction: 'Your destination is on the left.', verbalAlert: 'Your destination will be on the left.', verbalPre: 'Your destination is on the left.' }),
];

const plan = (distanceM: number, over: Partial<Parameters<typeof planAnnouncements>[0]> = {}) =>
  planAnnouncements({ maneuvers, upcomingIndex: 1, distanceToManeuverM: distanceM, costing: 'auto', thresholds, spoken: new Set(), ...over });

beforeEach(() => setActiveLanguage('en'));

describe('planAnnouncements', () => {
  it('says nothing while the turn is still far away', () => {
    expect(plan(900)).toEqual([]);
  });

  it('gives a heads-up inside the driving "far" distance, with a rounded spoken distance', () => {
    const a = plan(480);
    expect(a).toHaveLength(1);
    expect(a[0].key).toBe('far:1');
    expect(a[0].text).toBe('In 500 meters, turn right onto Lakeview Street.');
  });

  it('gives the immediate instruction inside the "near" distance, and never the heads-up after it', () => {
    const a = plan(120);
    expect(a.map(x => x.key)).toEqual(['near:1']);
    expect(a[0].text).toBe('Turn right onto Lakeview Street.');
    expect(plan(120, { spoken: new Set(['near:1']) })).toEqual([]);
    expect(plan(300, { spoken: new Set(['near:1']) })).toEqual([]); // GPS jitter back out
  });

  it('does not repeat an announcement already spoken', () => {
    expect(plan(480, { spoken: new Set(['far:1']) })).toEqual([]);
  });

  it('uses tens of metres, not hundreds, for walking', () => {
    expect(plan(300, { costing: 'pedestrian' })).toEqual([]);
    expect(plan(70, { costing: 'pedestrian' })[0].key).toBe('far:1');
    expect(plan(20, { costing: 'pedestrian' })[0].key).toBe('near:1');
  });

  it('skips the heads-up for the arrival maneuver but still announces it up close', () => {
    expect(planAnnouncements({ maneuvers, upcomingIndex: 2, distanceToManeuverM: 400, costing: 'auto', thresholds, spoken: new Set() })).toEqual([]);
    const a = planAnnouncements({ maneuvers, upcomingIndex: 2, distanceToManeuverM: 100, costing: 'auto', thresholds, spoken: new Set() });
    expect(a[0].text).toBe('Your destination is on the left.');
  });

  it('falls back to the display instruction when Valhalla sent no verbal text', () => {
    const bare = [man({}), man({ verbalAlert: undefined, verbalPre: undefined, instruction: 'Bear left.' })];
    const a = planAnnouncements({ maneuvers: bare, upcomingIndex: 1, distanceToManeuverM: 100, costing: 'auto', thresholds, spoken: new Set() });
    expect(a[0].text).toBe('Bear left.');
  });

  it('speaks Spanish framing when the app language is Spanish', () => {
    setActiveLanguage('es');
    const es = [man({}), man({ verbalAlert: 'Gire a la derecha hacia Lakeview Street.' })];
    const a = planAnnouncements({ maneuvers: es, upcomingIndex: 1, distanceToManeuverM: 480, costing: 'auto', thresholds, spoken: new Set() });
    expect(a[0].text).toBe('En 500 metros, gire a la derecha hacia Lakeview Street.');
  });
});

describe('spokenDistance / openingAnnouncement', () => {
  it('rounds the way people say distances', () => {
    expect(spokenDistance(480)).toBe('500 meters');
    expect(spokenDistance(143)).toBe('140 meters');
    expect(spokenDistance(1000)).toBe('1 kilometer');
    expect(spokenDistance(1500)).toBe('1.5 kilometers');
    expect(spokenDistance(2000)).toBe('2 kilometers');
  });

  it('opens the trip with the first maneuver, or nothing for an empty route', () => {
    expect(openingAnnouncement(maneuvers)?.text).toMatch(/^Drive east on Banak Street/);
    expect(openingAnnouncement([])).toBeNull();
  });
});
