import type { LngLatBounds } from '@maplibre/maplibre-react-native';
import { estimateTileCount } from './estimate';

it('counts the four basic sources and honors the satellite zoom limit', () => {
  const city: LngLatBounds = [-88.1962, 17.4995, -88.1961, 17.4996];
  expect(estimateTileCount(city, 16, 'basic')).toBe(4);
  expect(estimateTileCount(city, 16, 'hybrid')).toBe(3);
  expect(estimateTileCount(city, 14, 'hybrid')).toBe(10);
});
