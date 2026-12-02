import type { RouteResult } from './api';
import type { RouteDisplayCut } from './routeDisplay';

export function ferrySections(route: RouteResult, cut?: RouteDisplayCut): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  const coordinates = route.geometry.coordinates;
  let start: number | undefined;
  for (const { type, beginShapeIndex: index } of route.maneuvers) {
    const valid = Number.isInteger(index) && index >= 0 && index < coordinates.length;
    if (type === 28) start = valid ? index : undefined;
    if (type === 29) {
      if (valid && start != null && index > start && (!cut || cut.vertexIndex < index)) {
        const remaining = cut && cut.vertexIndex >= start
          ? [cut.position, ...coordinates.slice(cut.vertexIndex + 1, index + 1)]
          : coordinates.slice(start, index + 1);
        features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: remaining } });
      }
      start = undefined;
    }
  }
  return { type: 'FeatureCollection', features };
}
