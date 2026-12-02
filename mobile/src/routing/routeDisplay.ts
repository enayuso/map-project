import { shapeIndexAtAlong, type LonLat, type RouteGeometry } from './routeProgress';

export type RouteDisplayProgress = { geometry: RouteGeometry; alongM: number };
export type RouteDisplayCut = { vertexIndex: number; position: LonLat };

type RouteDisplay = {
  completed: GeoJSON.LineString | null;
  remaining: GeoJSON.LineString | null;
  cut?: RouteDisplayCut;
};

export function splitRouteForDisplay(geometry: RouteGeometry, alongM: number): RouteDisplay {
  const { coords, cumM, totalM } = geometry;
  if (!Number.isFinite(alongM) || alongM <= 0 || coords.length < 2 || totalM <= 0) {
    return { completed: null, remaining: { type: 'LineString', coordinates: coords } };
  }
  if (alongM >= totalM) {
    return { completed: { type: 'LineString', coordinates: coords }, remaining: null };
  }
  const index = shapeIndexAtAlong(geometry, alongM);
  const [lon, lat] = coords[index];
  const [nextLon, nextLat] = coords[index + 1];
  const ratio = (alongM - cumM[index]) / (cumM[index + 1] - cumM[index]);
  const position: LonLat = [lon + (nextLon - lon) * ratio, lat + (nextLat - lat) * ratio];
  return {
    completed: {
      type: 'LineString',
      coordinates: ratio === 0 ? coords.slice(0, index + 1) : [...coords.slice(0, index + 1), position],
    },
    remaining: { type: 'LineString', coordinates: [position, ...coords.slice(index + 1)] },
    cut: { vertexIndex: index, position },
  };
}
