import React from 'react';
import { OfflineManager, type LngLatBounds, type MapRef, type OfflinePack, type OfflinePackStatus } from '@maplibre/maplibre-react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { styleUrlFor } from './api';
import { searchAll } from '../search/api';
import { useOfflineMaps } from './useOfflineMaps';

it('downloads search data after map tiles, retries place data alone, and removes it with the map', async () => {
  const bounds: LngLatBounds = [-88.198, 17.495, -88.197, 17.497];
  const mapRef = { current: { getBounds: async () => bounds, getZoom: async () => 16 } as MapRef };
  const status: OfflinePackStatus = {
    id: 'belize-city', state: 'complete', percentage: 100, completedResourceCount: 20,
    completedResourceSize: 12345, completedTileCount: 17, completedTileSize: 10000, requiredResourceCount: 20,
  };
  const pack: OfflinePack = {
    id: 'belize-city', bounds, metadata: { label: 'Belize City', style: 'basic', createdAt: '2026-12-01T20:00:00Z' },
    status: async () => status, resume: async () => {}, pause: async () => {},
  };
  const createPack = jest.spyOn(OfflineManager, 'createPack').mockResolvedValue(pack);
  const listPacks = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue([]);
  const deletePack = jest.spyOn(OfflineManager, 'deletePack').mockImplementation(async () => {
    listPacks.mockResolvedValue([]);
  });
  const fetch = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No connection'));
  let state!: ReturnType<typeof useOfflineMaps>;
  let view!: ReactTestRenderer;

  function Panel() {
    state = useOfflineMaps(mapRef, () => {}, false, 6, 14);
    return null;
  }

  try {
    await act(async () => { view = create(<Panel />); });
    await act(async () => { state.toggle(); });
    await act(async () => { state.setLabel(' Belize City '); });
    await act(async () => { await state.downloadCurrentArea(); });
    expect(createPack.mock.calls[0][0]).toMatchObject({
      mapStyle: styleUrlFor('basic'), bounds, minZoom: 14, maxZoom: 16,
      metadata: { label: 'Belize City', style: 'basic' },
    });
    await act(async () => { createPack.mock.calls[0][2]?.(pack, { id: pack.id, message: 'Connection lost' }); });
    expect(state.downloadError).toBe('Connection lost');
    expect(state.downloading).toBe(false);

    await act(async () => { await state.downloadCurrentArea(); });
    expect(state.downloadError).toBeNull();
    expect(state.downloading).toBe(true);
    listPacks.mockResolvedValue([pack]);
    await act(async () => { createPack.mock.calls[1][1]?.(pack, status); });
    expect(state.downloading).toBe(false);
    expect(state.packs[0].placesStatus).toBe('failed');
    expect(state.packs[0].resourceCount).toBe(20);
    expect(fetch).toHaveBeenCalledTimes(1);

    await act(async () => view.unmount());
    await act(async () => { view = create(<Panel />); });
    await act(async () => { state.toggle(); });
    expect(state.packs).toMatchObject([{
      id: pack.id, bounds, metadata: pack.metadata, sizeBytes: 12345, tileCount: 17, resourceCount: 20,
      hasPlaces: false, placesStatus: 'missing',
    }]);

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        found: 1,
        hits: [{ document: {
          id: 'city-library', name: 'Belize City Library', aliases: ['Municipal Library'],
          location: [17.496, -88.1975], category: 'library', address: 'Albert Street',
        } }],
      }),
    } as Response);
    await act(async () => { await state.downloadPackPlaces(pack.id); });
    expect(state.packs[0].placesStatus).toBe('ready');
    const savedAt = state.packs[0].placesDownloadedAt;
    expect(savedAt).toEqual(expect.any(String));
    expect(createPack).toHaveBeenCalledTimes(2);
    await act(async () => { await state.downloadPackPlaces(pack.id); });
    expect(state.packs[0]).toMatchObject({ hasPlaces: true, placesStatus: 'failed', placesDownloadedAt: savedAt });
    await act(async () => view.unmount());
    await act(async () => { view = create(<Panel />); });
    await act(async () => { state.toggle(); });
    expect(state.packs[0].placesStatus).toBe('ready');
    await expect(searchAll('municipal lib')).resolves.toMatchObject([
      { name: 'Belize City Library', address: 'Albert Street', category: 'library' },
    ]);
    await act(async () => { await state.deletePack(pack.id); });
    expect(state.packs).toEqual([]);
    await expect(searchAll('municipal lib')).rejects.toThrow('No connection');
  } finally {
    await act(async () => view?.unmount());
    createPack.mockRestore();
    listPacks.mockRestore();
    deletePack.mockRestore();
    fetch.mockRestore();
  }
});

it('names the visible Belize City area and checks downloaded coverage without opening the panel', async () => {
  const bounds: LngLatBounds = [-88.21, 17.46, -88.17, 17.54];
  const mapRef = { current: {
    getBounds: async () => bounds, getZoom: async () => 13, getCenter: async () => [-88.19, 17.50],
  } as MapRef };
  const pack: OfflinePack = {
    id: 'city', bounds, metadata: { style: 'basic', minZoom: 11 },
    status: async () => ({ id: 'city', state: 'complete', percentage: 100, completedResourceCount: 20,
      completedTileCount: 17, completedResourceSize: 12345, completedTileSize: 10000, requiredResourceCount: 20 }),
    resume: async () => {}, pause: async () => {},
  };
  const listPacks = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue([pack]);
  const createPack = jest.spyOn(OfflineManager, 'createPack').mockResolvedValue(pack);
  let state!: ReturnType<typeof useOfflineMaps>;
  let view!: ReactTestRenderer;

  function Panel() {
    state = useOfflineMaps(mapRef, () => {}, false, 6, 13, true);
    return null;
  }

  try {
    await act(async () => { view = create(<Panel />); });
    expect(state.coverage).toBe('covered');
    await act(async () => { state.updateCoverage([-88.2, 17.49], 10); });
    expect(state.coverage).toBe('uncovered');
    await act(async () => { state.updateCoverage([-88.3, 17.49], 13); });
    expect(state.coverage).toBe('uncovered');
    await act(async () => { state.toggle(); });
    expect(state.suggestedLabel).toBe('Belize City');
    await act(async () => { await state.downloadCurrentArea(); });
    expect(createPack.mock.calls[0][0]).toMatchObject({ bounds, minZoom: 11, metadata: { label: 'Belize City', minZoom: 11 } });
  } finally {
    await act(async () => view?.unmount());
    listPacks.mockRestore();
    createPack.mockRestore();
  }
});
