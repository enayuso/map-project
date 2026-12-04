import type { LngLatBounds } from '@maplibre/maplibre-react-native';
import basic from '../styles/basic.json';
import hybrid from '../styles/hybrid.json';

type Style = 'basic' | 'hybrid';
const styles = { basic, hybrid };
export const MAX_OFFLINE_ZOOM = 16;
export const DISTRICT_OFFLINE_ZOOM = 14;
// Keep a custom pack within the largest district's approximate tile budget.
export const MAX_CUSTOM_OFFLINE_TILES = 12_000;

const tileY = (latitude: number, count: number) => {
  const radians = Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI / 180;
  return (1 - Math.asinh(Math.tan(radians)) / Math.PI) * count / 2;
};

export function estimateTileCount(bounds: LngLatBounds, minZoom: number, style: Style, maxZoom = MAX_OFFLINE_ZOOM): number {
  const [west, south, east, north] = bounds;
  if (!bounds.every(Number.isFinite) || west >= east || south >= north) return 0;

  let tiles = 0;
  for (const source of Object.values(styles[style].sources)) {
    if (!('tiles' in source)) continue;
    for (let z = Math.max(Math.ceil(minZoom), source.minzoom); z <= Math.min(maxZoom, source.maxzoom); z++) {
      const size = 2 ** z;
      const x = (longitude: number) => (longitude + 180) * size / 360;
      const columns = Math.max(0, Math.min(size, Math.ceil(x(east))) - Math.max(0, Math.floor(x(west))));
      const rows = Math.max(0, Math.min(size, Math.ceil(tileY(south, size))) - Math.max(0, Math.floor(tileY(north, size))));
      tiles += columns * rows;
    }
  }
  return tiles;
}
