const METERS_PER_EQUATOR = 40075016.686;
const TILE_WIDTH = 512;
const FEET_PER_METER = 1 / 0.3048;
const METERS_PER_MILE = 1609.344;
// A narrow-phone-friendly maximum. The bar can shrink as the label rounds down.
const MAX_BAR_WIDTH = 96;
export const ZOOM_EPSILON = 0.001;

export function zoomStep(zoom: number, direction: 1 | -1, min: number, max: number) {
  const target = Math.max(min, Math.min(max, zoom + direction));
  return Math.abs(target - zoom) < ZOOM_EPSILON ? zoom : target;
}

function roundedDistance(max: number): number {
  const order = 10 ** Math.floor(Math.log10(max));
  if (max >= order * 5) return order * 5;
  if (max >= order * 2) return order * 2;
  return order;
}

export function mapScale(zoom: number, latitude: number, units: 'km' | 'mi') {
  // MapLibre's 512-point Web Mercator world at zoom zero.
  const metersPerPoint = METERS_PER_EQUATOR * Math.cos(latitude * Math.PI / 180) / (TILE_WIDTH * 2 ** zoom);
  const maxMeters = metersPerPoint * MAX_BAR_WIDTH;
  if (units === 'mi') {
    if (maxMeters >= METERS_PER_MILE) {
      const miles = roundedDistance(maxMeters / METERS_PER_MILE);
      return { distance: miles, unit: 'mi', width: miles * METERS_PER_MILE / metersPerPoint };
    }
    const feet = roundedDistance(maxMeters * FEET_PER_METER);
    return { distance: feet, unit: 'ft', width: feet / FEET_PER_METER / metersPerPoint };
  }
  if (maxMeters >= 1000) {
    const km = roundedDistance(maxMeters / 1000);
    return { distance: km, unit: 'km', width: km * 1000 / metersPerPoint };
  }
  const meters = roundedDistance(maxMeters);
  return { distance: meters, unit: 'm', width: meters / metersPerPoint };
}
