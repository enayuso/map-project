import { mergeSearchResults, searchAll, type SearchResult } from './api';

const result = (name: string, lat: number, kind: SearchResult['kind'], subtitle: string): SearchResult => ({
  id: `${kind}-${lat}`, name, lat, lon: -88.02, kind, subtitle,
});

it('can look up Belize City coordinates and a full Plus Code while both search providers are unavailable', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'));
  try {
    await expect(searchAll('Belize City')).rejects.toThrow('Network request failed');
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockClear();

    await expect(searchAll('17.496142, -88.197593')).resolves.toMatchObject([{ lat: 17.496142, lon: -88.197593 }]);
    const [plusCode] = await searchAll('769HFRW2+FX');
    expect(plusCode.lat).toBeCloseTo(17.496142, 3);
    expect(plusCode.lon).toBeCloseTo(-88.197593, 3);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

it('merges a nearby provider duplicate and preserves terminals with the same name in different towns', () => {
  const name = 'Caye Caulker Water Taxi';
  const indexedTerminal = result(name, 17.74356, 'poi', 'transport');
  const caulker = result(name, 17.74355, 'place', 'Caye Caulker Village');
  const sanPedro = { ...result(name, 17.919, 'place', 'San Pedro Town'), lon: -87.96 };

  expect(mergeSearchResults(name, [caulker, sanPedro], [indexedTerminal])).toEqual([
    { ...indexedTerminal, subtitle: 'Caye Caulker Village' },
    sanPedro,
  ]);
});

it('ranks a reviewed alias and keeps the official address when the geocoder names the same map feature differently', () => {
  const park = {
    ...result('Orange Walk Central Park', 18.0804, 'poi', 'Orange Walk Town'),
    osmRef: 'way/206292135',
    aliases: ['Queen Elizabeth Park', 'Queen Elizabeth II Park'],
    address: 'Orange Walk Town',
  };
  const other = result('Elizabeth Garden', 18.076, 'poi', 'Orange Walk Town');
  const geocoderPark = {
    ...result('Queen Elizabeth II Park', 18.08028, 'place', 'Louisiana'),
    osmRef: park.osmRef,
  };
  expect(mergeSearchResults('Queen Elizabeth Park', [geocoderPark], [other, park]))
    .toEqual([{ ...park, subtitle: park.address }, other]);
});

it('combines a reviewed map feature with its older geocoder name and ranks a searchable alias', () => {
  const reviewed = {
    ...result('Orange Walk Central Park', 18.0804, 'poi', 'Orange Walk Town'),
    osmRef: 'way/206292135',
    aliases: ['Queen Elizabeth Park', 'Queen Elizabeth II Park'],
    address: 'Orange Walk Town',
  };
  const unrelated = result('Elizabeth Garden', 18.075, 'poi', 'Orange Walk Town');
  const geocoder = { ...result('Queen Elizabeth II Park', 18.08028, 'place', 'Louisiana'), osmRef: reviewed.osmRef };
  expect(mergeSearchResults('Queen Elizabeth Park', [geocoder], [unrelated, reviewed])).toEqual([reviewed, unrelated]);
});
