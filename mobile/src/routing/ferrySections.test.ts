import { ferrySections } from './ferrySections';
import type { RouteManeuver, RouteResult } from './api';

const coordinates = [[-88.2, 17.5], [-88.18, 17.5], [-88.12, 17.55], [-88.07, 17.61]];
const maneuver = (type: number, beginShapeIndex: number): RouteManeuver =>
  ({ type, beginShapeIndex, instruction: '', distanceKm: 0, durationSec: 0 });
const route = (...maneuvers: RouteManeuver[]): RouteResult => ({
  distanceKm: 15, durationMin: 20, hasFerry: true, encodedShape: '',
  geometry: { type: 'LineString', coordinates }, maneuvers,
});

it('highlights geometry between real ferry entry and exit maneuvers', () => {
  const result = ferrySections(route(maneuver(28, 1), maneuver(29, 3)));
  expect(result.features.map(feature => feature.geometry.coordinates)).toEqual([coordinates.slice(1, 4)]);
});

it('omits incomplete and invalid ferry spans', () => {
  const result = ferrySections(route(maneuver(28, 1), maneuver(29, 8), maneuver(29, 3)));
  expect(result.features).toEqual([]);
});

it('clips the ferry overlay at the visual route progress point', () => {
  const ferry = route(maneuver(28, 1), maneuver(29, 3));
  const position: [number, number] = [-88.10, 17.57];
  expect(ferrySections(ferry, { vertexIndex: 2, position }).features[0].geometry.coordinates)
    .toEqual([position, coordinates[3]]);
  expect(ferrySections(ferry, { vertexIndex: 3, position: coordinates[3] as [number, number] }).features).toEqual([]);
});
