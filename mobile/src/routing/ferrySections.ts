import type { RouteResult } from './api';

export function ferrySections(route: RouteResult): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  const coordinates = route.geometry.coordinates;
  let start: number | undefined;
  for (const { type, beginShapeIndex: index } of route.maneuvers) {
    const valid = Number.isInteger(index) && index >= 0 && index < coordinates.length;
    if (type === 28) start = valid ? index : undefined;
    if (type === 29) {
      if (valid && start != null && index > start) {
        features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coordinates.slice(start, index + 1) } });
      }
      start = undefined;
    }
  }
  return { type: 'FeatureCollection', features };
}
