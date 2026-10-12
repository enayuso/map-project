import { mergeConfig } from './merge';
import { DEFAULT_CONFIG } from './types';

describe('mergeConfig', () => {
  it('returns the defaults for garbage input', () => {
    for (const bad of [undefined, null, 5, 'x', [], {}]) expect(mergeConfig(bad)).toEqual(DEFAULT_CONFIG);
  });

  it('applies known values and keeps defaults for missing keys', () => {
    const c = mergeConfig({ features: { weather: false }, navigation: { driveAnnounceFarM: 800 } });
    expect(c.features.weather).toBe(false);
    expect(c.features.directions).toBe(true);
    expect(c.navigation.driveAnnounceFarM).toBe(800);
    expect(c.navigation.walkAnnounceFarM).toBe(DEFAULT_CONFIG.navigation.walkAnnounceFarM);
  });

  it('ignores unknown keys, including anything URL-shaped', () => {
    const c = mergeConfig({ apiUrl: 'http://evil.example', features: { nope: true }, map: { tileUrl: 'x' } }) as any;
    expect(c.apiUrl).toBeUndefined();
    expect(c.features.nope).toBeUndefined();
    expect(c.map.tileUrl).toBeUndefined();
  });

  it('keeps the default when a value has the wrong type', () => {
    const c = mergeConfig({ features: { weather: 'yes' }, map: { minZoom: '9' }, voice: { engine: 5 } }) as any;
    expect(c.features.weather).toBe(true);
    expect(c.map.minZoom).toBe(DEFAULT_CONFIG.map.minZoom);
    expect(c.voice.engine).toBe('device');
  });
});
