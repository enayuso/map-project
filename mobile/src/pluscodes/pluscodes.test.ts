import { DEFAULT_REFERENCE, encodePlusCode, parsePlusCodeQuery, shortPlusCode } from './pluscodes';

// Vectors from github.com/google/open-location-code (test_data/*.csv).
describe('plus codes', () => {
  it("encodes the package's own documented example (47.365590, 8.524997 -> 8FVC9G8F+6X)", () => {
    // encodePlusCode uses 11 characters, i.e. the documented 10-character code plus one refinement.
    expect(encodePlusCode(47.36559, 8.524997).startsWith('8FVC9G8F+6X')).toBe(true);
    // ...and its documented short-code recovery (README: recoverNearest('9G8F+6X', 47.4, 8.6)).
    expect(parsePlusCodeQuery('9G8F+6X', { lat: 47.4, lon: 8.6 })!.code).toBe('8FVC9G8F+6X');
  });

  it('round-trips a Belize point to within the code cell (~3 m)', () => {
    const lat = 17.4961;
    const lon = -88.1976;
    const parsed = parsePlusCodeQuery(encodePlusCode(lat, lon))!;
    expect(Math.abs(parsed.lat - lat)).toBeLessThan(0.0001);
    expect(Math.abs(parsed.lon - lon)).toBeLessThan(0.0001);
  });

  it('shortens and recovers a short code near the reference', () => {
    const lat = 17.9167;
    const lon = -87.9667;
    const short = shortPlusCode(lat, lon);
    expect(short).toHaveLength(8); // the 11-character code minus its first 4
    const parsed = parsePlusCodeQuery(`${short} San Pedro`, { lat: 17.9, lon: -87.95 })!;
    expect(Math.abs(parsed.lat - lat)).toBeLessThan(0.0001);
    expect(Math.abs(parsed.lon - lon)).toBeLessThan(0.0001);
  });

  it('does not hijack ordinary searches', () => {
    for (const q of ['Cafe', 'Belize City', 'Sinatra Restaurant', '12 Queen St', 'C++', '', '+', 'hello+world']) {
      expect(parsePlusCodeQuery(q, DEFAULT_REFERENCE)).toBeNull();
    }
  });

  it('is case-insensitive and ignores surrounding whitespace', () => {
    const code = encodePlusCode(17.5, -88.2);
    expect(parsePlusCodeQuery(`  ${code.toLowerCase()}  `)!.code).toBe(code);
  });
});
