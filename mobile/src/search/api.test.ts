import { mergeSearchResults, searchAll, type SearchResult } from './api';
import { getSearchReference, setSearchReference } from './searchReference';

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

it('reports an incomplete search when one provider fails and the other finds nothing', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    if (String(url).includes('/documents/search')) throw new Error('Place index unavailable');
    return { ok: true, json: async () => [] } as Response;
  });
  try {
    await expect(searchAll('Lamanai')).rejects.toThrow('Place index unavailable');
    fetch.mockImplementation(async url => String(url).includes('/documents/search')
      ? { ok: true, json: async () => ({ hits: [] }) } as Response
      : { ok: true, json: async () => [] } as Response);
    await expect(searchAll('Lamanai')).resolves.toEqual([]);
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

it('puts a local civic destination ahead of a distant exact label and keeps both results', () => {
  const council = {
    ...result('Orange Walk Town Council', 18.0805, 'poi', 'Orange Walk Town'),
    lon: -88.5614,
    aliases: ['Town Hall'],
  };
  const farTownHall = result('Town Hall', 17.05, 'place', 'Elsewhere');
  const reference = { lat: 18.08, lon: -88.56 };
  expect(mergeSearchResults('Town Hall', [farTownHall], [council], reference)).toEqual([council, farTownHall]);
  expect(mergeSearchResults('Town Hall', [farTownHall], [council], farTownHall)).toEqual([farTownHall, council]);
});

it('ranks municipal markets by the search area when more than one town matches', () => {
  const orangeWalk = {
    ...result('Fort Cairns Market', 18.08084, 'poi', 'Orange Walk Town'),
    lon: -88.56191,
    aliases: ['Orange Walk Municipal Market'],
  };
  const sanIgnacio = {
    ...result('San Ignacio Market', 17.16024, 'poi', 'San Ignacio'),
    lon: -89.06906,
    aliases: ['San Ignacio Municipal Market'],
  };
  const markets = [sanIgnacio, orangeWalk];
  expect(mergeSearchResults('municipal market', [], markets, orangeWalk)).toEqual([orangeWalk, sanIgnacio]);
  expect(mergeSearchResults('municipal market', [], markets, sanIgnacio)).toEqual([sanIgnacio, orangeWalk]);
});

it('ranks a nearby hospital above exact hospital names elsewhere', () => {
  const local = { ...result('Northern Regional Hospital', 18.094, 'poi', 'Orange Walk'), lon: -88.563 };
  const distant = { ...result('Hospital', 17.25, 'poi', 'Belmopan'), lon: -88.77 };
  const reference = { lat: 18.08, lon: -88.56 };
  expect(mergeSearchResults('hospital', [], [distant, local], reference)).toEqual([local, distant]);
});

it('uses the replacement for an obsolete post office reference and keeps its routing coordinates', () => {
  const branch = {
    ...result('Orange Walk Post Office', 18.080108, 'poi', 'Orange Walk Town'),
    lon: -88.5616356,
    osmRef: 'way/376471353',
    obsoleteOsmRefs: ['node/9741978956'],
    address: 'Queen Victoria Avenue, Orange Walk Town',
  };
  const obsolete = {
    ...result('Orange Walk Post Office', 18.080512, 'place', 'Inside Town Hall'),
    lon: -88.5614841,
    osmRef: 'node/9741978956',
  };
  expect(mergeSearchResults('Post Office', [obsolete], [branch], branch)).toEqual([
    { ...branch, subtitle: branch.address },
  ]);
});

it('limits local server ranking to the supported civic terms', async () => {
  const originalReference = getSearchReference();
  setSearchReference({ lat: 18.08, lon: -88.56 });
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) => ({
    ok: true,
    json: async () => String(url).includes('/documents/search') ? { hits: [] } : [],
  } as Response));
  try {
    for (const query of ['Town Hall', 'hospital', 'Orange Walk Town Hall', 'town hall ` || *']) {
      fetch.mockClear();
      await searchAll(query);
      const typesense = fetch.mock.calls.find(([url]) => String(url).includes('/documents/search'));
      const search = new URL(String(typesense?.[0])).searchParams;
      expect(search.get('q')).toBe(query);
      expect(search.get('sort_by')?.startsWith('_eval(')).toBe(query === 'Town Hall' || query === 'hospital');
      expect(fetch).toHaveBeenCalledTimes(2);
    }
  } finally {
    fetch.mockRestore();
    setSearchReference(originalReference);
  }
});
