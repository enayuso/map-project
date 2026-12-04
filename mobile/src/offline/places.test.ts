import * as storageModule from '@react-native-async-storage/async-storage';
import { OfflineManager, type LngLatBounds, type OfflinePack } from '@maplibre/maplibre-react-native';
import { fetchOfflinePlacePages, searchAll, searchNearbyForMap, type SearchResult } from '../search/api';
import { getOfflinePlaceDownload, removeOfflinePlaces, saveOfflinePlaces, searchOfflinePlaces } from './places';

const bounds: LngLatBounds = [-88.59, 18.05, -88.53, 18.11];
const city = { lat: 18.08, lon: -88.56 };
const park = {
  id: 'park', location: [city.lat, city.lon], name: 'Orange Walk Central Park',
  aliases: ['Queen Elizabeth II Park'], locality: 'Orange Walk', category: 'park',
};
const example = (id: string) => ({ ...park, id, name: `Shop ${id}`, aliases: [] });
const response = (found: number, docs: typeof park[]) => ({
  ok: true,
  json: async () => ({ found, hits: docs.map(document => ({ document })) }),
} as Response);

it('downloads all area pages, retaining verified fields and excluding results beyond the map bounds', async () => {
  const firstPage = Array.from({ length: 200 }, (_, i) => example(String(i)));
  const fetch = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(response(202, firstPage))
    .mockResolvedValueOnce(response(202, [park, { ...example('outside'), location: [17.5, -88.2] }]));

  try {
    const pages = await fetchOfflinePlacePages(bounds);
    expect(pages.map(page => page.length)).toEqual([200, 1]);
    expect(pages[1][0]).toMatchObject({ id: 'poi-park', ...city, aliases: park.aliases });
    expect(fetch.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('page'))).toEqual(['1', '2']);
    expect(new URL(String(fetch.mock.calls[0][0])).searchParams.get('filter_by')).toBe(
      'location:(18.05,-88.59,18.05,-88.53,18.11,-88.53,18.11,-88.59)',
    );
    fetch.mockResolvedValueOnce(response(201, firstPage)).mockResolvedValueOnce(response(201, []));
    await expect(fetchOfflinePlacePages(bounds)).rejects.toThrow('Incomplete offline place results');
  } finally {
    fetch.mockRestore();
  }
});

it('reads persisted packs after a cold search start, publishes instantly on a slow connection, and deduplicates overlaps', async () => {
  const packs = ['orange-walk', 'overlap'].map(id => ({ id }) as OfflinePack);
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(1, [park]));
  const [page] = await fetchOfflinePlacePages(bounds);
  await saveOfflinePlaces(packs[0].id, [page]);
  await saveOfflinePlaces(packs[1].id, [page]);

  try {
    // Reload the search modules while keeping the database and native pack
    // inventory alive, as they would be after terminating the app process.
    jest.doMock('@react-native-async-storage/async-storage', () => storageModule);
    jest.doMock('./api', () => ({ listOfflinePacks: async () => packs }));
    await jest.isolateModulesAsync(async () => {
      const { searchAll: coldSearch } = require('../search/api') as typeof import('../search/api');
      const controller = new AbortController();
      fetch.mockImplementation(() => new Promise(() => {}));
      let showDownloaded!: () => void;
      const displayed = new Promise<void>(resolve => { showDownloaded = resolve; });
      const onResults = jest.fn((_matches, source) => { if (source === 'downloaded') showDownloaded(); });
      const results = coldSearch('quéen eli', { onResults, signal: controller.signal });
      try {
        await displayed;
        expect(onResults).toHaveBeenCalledWith([{ ...page[0], downloadedAt: expect.any(Number) }], 'downloaded');
      } finally {
        controller.abort();
        await results;
      }

      fetch.mockRejectedValue(new Error('Airplane mode'));
      await expect(coldSearch('queen elizabeth II', { onResults })).resolves.toEqual([{ ...page[0], downloadedAt: expect.any(Number) }]);
      await expect(coldSearch('nothing here', { onResults })).resolves.toEqual([]);
      expect(onResults).toHaveBeenLastCalledWith([], 'downloaded');
    });
  } finally {
    jest.dontMock('./api');
    jest.dontMock('@react-native-async-storage/async-storage');
    fetch.mockRestore();
    await Promise.all(packs.map(pack => removeOfflinePlaces(pack.id)));
  }
});

it('keeps online search results authoritative when downloaded data is available', async () => {
  const pack = { id: 'orange-walk-online' } as OfflinePack;
  const list = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue([pack]);
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(1, [park]));
  try {
    await saveOfflinePlaces(pack.id, await fetchOfflinePlacePages(bounds));
    expect(await getOfflinePlaceDownload(pack.id)).toMatchObject({ pages: 1, downloadedAt: expect.any(String) });
    fetch.mockImplementation(async url => String(url).includes('/documents/search')
      ? response(1, [{ ...park, name: 'Updated Orange Walk Central Park' }])
      : { ok: true, json: async () => [] } as Response);
    const [updated] = await searchAll('queen elizabeth');
    expect(updated.name).toBe('Updated Orange Walk Central Park');
    expect(updated).not.toHaveProperty('downloadedAt');
    fetch.mockImplementation(async url => String(url).includes('/documents/search')
      ? response(1, [{ ...park, id: 'other', name: 'Queen Elizabeth Point' }])
      : { ok: true, json: async () => [] } as Response);
    await expect(searchAll('queen elizabeth')).resolves.toMatchObject([
      { name: 'Queen Elizabeth Point' }, { name: 'Orange Walk Central Park', downloadedAt: expect.any(Number) },
    ]);
  } finally {
    await removeOfflinePlaces(pack.id);
    fetch.mockRestore();
    list.mockRestore();
  }
});

it('uses the map area for generic civic queries across packs and preserves fully named searches', async () => {
  const local = { ...city, id: 'local-city', name: 'Northern Regional Hospital', kind: 'poi', subtitle: 'Orange Walk Town' } satisfies SearchResult;
  const distant = { lat: 17.25, lon: -88.77, id: 'other-city', name: 'Hospital', kind: 'poi', subtitle: 'Belmopan' } satisfies SearchResult;
  const packs = [local, distant].map(({ id }) => ({ id }) as OfflinePack);
  const list = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue(packs);
  try {
    await saveOfflinePlaces(local.id, [[local]]);
    await saveOfflinePlaces(distant.id, [[distant]]);
    await expect(searchOfflinePlaces('hospital', city)).resolves.toMatchObject([local, distant]);
    await expect(searchOfflinePlaces('hospital', distant)).resolves.toMatchObject([distant, local]);
    await expect(searchOfflinePlaces('Northern Regional Hospital', distant)).resolves.toMatchObject([local]);
  } finally {
    await Promise.all(packs.map(pack => removeOfflinePlaces(pack.id)));
    list.mockRestore();
  }
});

it('shows downloaded nearby categories during a connection failure and uses online results after recovery', async () => {
  const pack = { id: 'category-download' } as OfflinePack;
  const cafe: SearchResult = { ...city, id: 'offline-cafe', name: 'Local Cafe', subtitle: '', kind: 'poi', category: 'cafe' };
  const other = { ...cafe, id: 'other-category', category: 'restaurant' };
  const distant = { ...cafe, id: 'distant-cafe', lat: 17.5 };
  const list = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue([pack]);
  let rejectFetch!: (error: Error) => void;
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((_, reject) => { rejectFetch = reject; }));
  try {
    await saveOfflinePlaces(pack.id, [[cafe, other, distant]]);
    let showDownloaded!: (places: SearchResult[]) => void;
    const displayed = new Promise<SearchResult[]>(resolve => { showDownloaded = resolve; });
    const pending = searchNearbyForMap('cafe', city, 2, { onDownloaded: showDownloaded });
    try {
      await expect(displayed).resolves.toEqual([cafe]);
    } finally {
      rejectFetch(new Error('Airplane mode'));
      await expect(pending).resolves.toEqual({ places: [cafe], downloaded: true });
    }
    fetch.mockResolvedValue(response(1, [{ ...park, id: 'current-cafe', name: 'Current Cafe', category: 'cafe' }]));
    await expect(searchNearbyForMap('cafe', city, 2)).resolves.toMatchObject({
      places: [{ id: 'poi-current-cafe', name: 'Current Cafe' }], downloaded: false,
    });
    await removeOfflinePlaces(pack.id);
    fetch.mockRejectedValue(new Error('Airplane mode'));
    await expect(searchNearbyForMap('cafe', city, 2)).rejects.toThrow('Airplane mode');
  } finally {
    await removeOfflinePlaces(pack.id);
    fetch.mockRestore();
    list.mockRestore();
  }
});


it('keeps the newest copy of a place when native pack order differs from download order', async () => {
  const packs = ['newer-overlap', 'older-overlap'].map(id => ({ id }) as OfflinePack);
  const list = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue(packs);
  const place = { ...city, id: 'shared-place', name: 'Central Park', subtitle: 'Old address', kind: 'poi' } satisfies SearchResult;
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2026-12-01T09:00:00Z'));
    await saveOfflinePlaces(packs[1].id, [[place]]);
    jest.setSystemTime(new Date('2026-12-03T09:00:00Z'));
    const updated = { ...place, subtitle: 'Current address' };
    await saveOfflinePlaces(packs[0].id, [[updated]]);
    await expect(searchOfflinePlaces('Central Park', city)).resolves.toEqual([
      { ...updated, downloadedAt: Date.parse('2026-12-03T09:00:00Z') },
    ]);
  } finally {
    await Promise.all(packs.map(pack => removeOfflinePlaces(pack.id)));
    jest.useRealTimers();
    list.mockRestore();
  }
});
