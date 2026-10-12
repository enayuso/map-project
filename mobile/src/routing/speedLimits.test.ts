import { kmhToMph, limitAtShapeIndex, nearestShapeIndex, segmentsFromEdges } from './speedLimits';

describe('speed limits', () => {
  it('converts Valhalla km/h to the mph Belize signs use', () => {
    expect(kmhToMph(40)).toBe(25);
    expect(kmhToMph(89)).toBe(55);
    expect(kmhToMph(24)).toBe(15);
  });

  it('merges adjacent edges with one limit and drops edges with none', () => {
    const segs = segmentsFromEdges([
      { speed_limit: 40, begin_shape_index: 0, end_shape_index: 3 },
      { speed_limit: 40, begin_shape_index: 3, end_shape_index: 4 },
      { begin_shape_index: 4, end_shape_index: 9 }, // no limit known
      { speed_limit: 0, begin_shape_index: 9, end_shape_index: 12 }, // 0 = unknown too
      { speed_limit: 89, begin_shape_index: 12, end_shape_index: 20 },
    ]);
    expect(segs).toEqual([
      { startIndex: 0, endIndex: 4, limitMph: 25 },
      { startIndex: 12, endIndex: 20, limitMph: 55 },
    ]);
  });

  it('reports a limit only where one is known', () => {
    const segs = [{ startIndex: 0, endIndex: 4, limitMph: 25 }];
    expect(limitAtShapeIndex(segs, 2)).toBe(25);
    expect(limitAtShapeIndex(segs, 4)).toBeNull();
    expect(limitAtShapeIndex([], 0)).toBeNull();
  });

  it('finds the nearest route vertex only inside the given window', () => {
    // A route that doubles back: vertex 0 and vertex 6 are at the same place.
    const coords: [number, number][] = [[0, 0], [0.001, 0], [0.002, 0], [0.003, 0], [0.002, 0], [0.001, 0], [0, 0]];
    expect(nearestShapeIndex(coords, { lat: 0, lon: 0.0021 }, 0, 3)).toBe(2);
    expect(nearestShapeIndex(coords, { lat: 0, lon: 0.0001 }, 4, 6)).toBe(6); // not vertex 0
  });
});
