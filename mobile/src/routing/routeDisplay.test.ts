import { splitRouteForDisplay } from './routeDisplay';
import { buildRouteGeometry } from './routeProgress';

const path = buildRouteGeometry([[-88.2, 17.50], [-88.2, 17.51], [-88.2, 17.52]]);

it('shares the interpolated cut point between traveled and upcoming geometry', () => {
  const display = splitRouteForDisplay(path, (path.cumM[1] + path.cumM[2]) / 2);
  expect(display.cut?.vertexIndex).toBe(1);
  expect(display.cut?.position[1]).toBeCloseTo(17.515);
  expect(display.completed?.coordinates.at(-1)).toEqual(display.remaining?.coordinates[0]);
  expect(display.remaining?.coordinates.at(-1)).toEqual(path.coords.at(-1));
});

it('preserves full preview and arrival shapes and does not duplicate an exact cut vertex', () => {
  expect(splitRouteForDisplay(path, 0).remaining?.coordinates).toBe(path.coords);
  const atVertex = splitRouteForDisplay(path, path.cumM[1]);
  expect(atVertex.completed?.coordinates).toEqual(path.coords.slice(0, 2));
  expect(atVertex.remaining?.coordinates).toEqual(path.coords.slice(1));
  const arrived = splitRouteForDisplay(path, path.totalM);
  expect(arrived.completed?.coordinates).toBe(path.coords);
  expect(arrived.remaining).toBeNull();
});
