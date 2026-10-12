import { parseCoordinateQuery } from './coordinates';

describe('parseCoordinateQuery', () => {
  it('parses decimal pairs with comma or space', () => {
    expect(parseCoordinateQuery('17.4951, -88.1963')).toEqual({ lat: 17.4951, lon: -88.1963 });
    expect(parseCoordinateQuery('17.4951 -88.1963')).toEqual({ lat: 17.4951, lon: -88.1963 });
    expect(parseCoordinateQuery('  17.5;-88.2 ')).toEqual({ lat: 17.5, lon: -88.2 });
  });

  it('parses hemisphere letters, in either order', () => {
    expect(parseCoordinateQuery('N 17.4951 W 88.1963')).toEqual({ lat: 17.4951, lon: -88.1963 });
    expect(parseCoordinateQuery('17.4951N 88.1963W')).toEqual({ lat: 17.4951, lon: -88.1963 });
    expect(parseCoordinateQuery('W88.1963 N17.4951')).toEqual({ lat: 17.4951, lon: -88.1963 });
  });

  it('parses degrees-minutes-seconds', () => {
    const p = parseCoordinateQuery('17°29\'42"N 88°11\'47"W')!;
    expect(p.lat).toBeCloseTo(17.495, 3);
    expect(p.lon).toBeCloseTo(-88.1964, 3);
  });

  it('ignores ordinary queries and points outside Belize', () => {
    expect(parseCoordinateQuery('Sinatra Restaurant')).toBeNull();
    expect(parseCoordinateQuery('123 456')).toBeNull();
    expect(parseCoordinateQuery('51.5074, -0.1278')).toBeNull();
    expect(parseCoordinateQuery('17.5')).toBeNull();
  });
});
