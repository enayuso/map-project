import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearParkedSpot, isOnBelizeLand, isParkedSpot, loadParkedSpot, parkedAge, saveParkedSpot } from './parking';

describe('parked spot', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('round-trips, replaces and clears', async () => {
    expect(await loadParkedSpot()).toBeNull();
    await saveParkedSpot({ lat: 17.5, lon: -88.2, savedAt: 1 });
    await saveParkedSpot({ lat: 18.4, lon: -88.4, savedAt: 2 });
    expect(await loadParkedSpot()).toEqual({ lat: 18.4, lon: -88.4, savedAt: 2 });
    await clearParkedSpot();
    expect(await loadParkedSpot()).toBeNull();
  });

  it('ignores corrupt stored data', async () => {
    await AsyncStorage.setItem('belizemap:parked-car', '{"lat":"x"}');
    expect(await loadParkedSpot()).toBeNull();
    expect(isParkedSpot({ lat: 100, lon: 0, savedAt: 1 })).toBe(false);
  });

  it('allows parking on Belize land, including cayes, and excludes the neighboring map context', () => {
    expect(isOnBelizeLand(-88.191, 17.503)).toBe(true);
    expect(isOnBelizeLand(-87.9622, 17.9204)).toBe(true);
    expect(isOnBelizeLand(-89.22, 17.05)).toBe(false);
    expect(isOnBelizeLand(-88.0, 17.5)).toBe(false);
  });

  it('describes how long ago', () => {
    const now = 10_000_000;
    expect(parkedAge(now - 5 * 60000, now)).toEqual({ key: 'min', n: 5 });
    expect(parkedAge(now - 3 * 3600000, now)).toEqual({ key: 'hour', n: 3 });
    expect(parkedAge(now - 72 * 3600000, now)).toEqual({ key: 'day', n: 3 });
    expect(parkedAge(now, now)).toEqual({ key: 'min', n: 1 });
  });
});
