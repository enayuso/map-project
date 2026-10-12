import { formatDistance, formatDistanceWhole, kmToMiles, lengthToKm, setActiveUnits } from './units';

describe('units', () => {
  it('formats kilometers like before', () => {
    expect(formatDistance(0.18, 'km')).toBe('180 m');
    expect(formatDistance(1.84, 'km')).toBe('1.8 km');
  });

  it('formats miles, with feet for short distances', () => {
    expect(formatDistance(1.8, 'mi')).toBe('1.1 mi');
    expect(formatDistance(0.05, 'mi')).toBe('160 ft');
    expect(formatDistance(0, 'mi')).toBe('0 ft');
  });

  it('uses the active unit by default', () => {
    setActiveUnits('mi');
    expect(formatDistance(1.609344)).toBe('1.0 mi');
    setActiveUnits('km');
    expect(formatDistance(1.609344)).toBe('1.6 km');
  });

  it('converts Valhalla lengths back to km', () => {
    expect(lengthToKm(1, 'miles')).toBeCloseTo(1.609344);
    expect(lengthToKm(3.5, 'kilometers')).toBe(3.5);
    expect(lengthToKm(3.5, undefined)).toBe(3.5);
    expect(kmToMiles(1.609344)).toBeCloseTo(1);
    expect(formatDistanceWhole(16.09, 'mi')).toBe('10 mi');
  });
});
