import { classificationLabel, parseStorms } from './storms';

const feed = {
  activeStorms: [
    { id: 'ep202026', name: 'Simon', classification: 'HU', intensity: '100', latitudeNumeric: 19.9, longitudeNumeric: -106.2 },
    {
      id: 'al142026',
      name: 'Omar',
      classification: 'TS',
      intensity: '50',
      latitudeNumeric: 17.5,
      longitudeNumeric: -87.2,
      movementDir: 280,
      movementSpeed: 10,
      lastUpdate: '2026-10-12T06:00:00.000Z',
      publicAdvisory: { url: 'https://www.nhc.noaa.gov/text/MIATCPAT4.shtml' },
    },
    { id: 'al152026', name: 'Far', classification: 'TD', intensity: '30', latitudeNumeric: 30, longitudeNumeric: -50 },
  ],
};

describe('parseStorms', () => {
  it('keeps Atlantic storms only, nearest first, with mph and distance', () => {
    const s = parseStorms(feed);
    expect(s.map(x => x.name)).toEqual(['Omar', 'Far']);
    expect(s[0].windMph).toBe(58);
    expect(s[0].movementMph).toBe(12);
    expect(s[0].distanceKm).toBeGreaterThan(100);
    expect(s[0].distanceKm).toBeLessThan(115);
    expect(s[0].advisoryUrl).toContain('MIATCPAT4');
  });

  it('tolerates an empty or malformed feed', () => {
    expect(parseStorms({ activeStorms: [] })).toEqual([]);
    expect(parseStorms(null)).toEqual([]);
    expect(parseStorms({ activeStorms: [{ id: 'al012026' }] })).toEqual([]);
  });

  it('labels known classifications and passes unknown codes through', () => {
    expect(classificationLabel('HU')).toBe('Hurricane');
    expect(classificationLabel('ZZ')).toBe('ZZ');
  });
});
