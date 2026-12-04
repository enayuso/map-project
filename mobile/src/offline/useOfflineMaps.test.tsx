import React from 'react';
import { OfflineManager, type LngLatBounds, type MapRef, type OfflinePack, type OfflinePackStatus } from '@maplibre/maplibre-react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { styleUrlFor } from './api';
import { searchAll } from '../search/api';
import { useOfflineMaps } from './useOfflineMaps';
import { OFFLINE_DISTRICTS } from './districts';
import { DISTRICT_OFFLINE_ZOOM } from './estimate';

it('resumes an interrupted map after relaunch and retries its place download separately', async () => {
  const bounds: LngLatBounds = [-88.198, 17.495, -88.197, 17.497];
  const mapRef = { current: { getBounds: async () => bounds, getZoom: async () => 16 } as MapRef };
  const status: OfflinePackStatus = {
    id: 'belize-city', state: 'complete', percentage: 100, completedResourceCount: 20,
    completedResourceSize: 12345, completedTileCount: 17, completedTileSize: 10000, requiredResourceCount: 20,
  };
  let nativeStatus: OfflinePackStatus = {
    ...status, state: 'inactive', percentage: 40, completedResourceCount: 8, completedResourceSize: 5000,
  };
  const pack: OfflinePack = {
    id: 'belize-city', bounds, metadata: { label: 'Belize City', style: 'basic', createdAt: '2026-12-01T20:00:00Z' },
    status: async () => nativeStatus,
    resume: jest.fn(async () => {}),
    pause: jest.fn(async () => {}),
  };
  const otherPack: OfflinePack = {
    id: 'other', bounds, metadata: { label: 'Other area', style: 'basic' },
    status: async () => ({ ...nativeStatus, id: 'other', state: 'inactive' }),
    resume: async () => {}, pause: async () => {},
  };
  const createPack = jest.spyOn(OfflineManager, 'createPack').mockResolvedValue(pack);
  const listPacks = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue([otherPack]);
  const getPack = jest.spyOn(OfflineManager, 'getPack').mockResolvedValue(pack);
  const addListener = jest.spyOn(OfflineManager, 'addListener');
  const removeListener = jest.spyOn(OfflineManager, 'removeListener');
  const deletePack = jest.spyOn(OfflineManager, 'deletePack').mockImplementation(async id => {
    listPacks.mockResolvedValue(id === otherPack.id ? [pack] : []);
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
    await act(async () => { state.selectArea('custom'); });
    await act(async () => { state.setLabel(' Belize City '); });
    await act(async () => { await state.downloadSelectedArea(); });
    expect(createPack.mock.calls[0][0]).toMatchObject({
      mapStyle: styleUrlFor('basic'), bounds, minZoom: 14, maxZoom: 16,
      metadata: { label: 'Belize City', style: 'basic' },
    });
    listPacks.mockResolvedValue([pack, otherPack]);
    await act(async () => { createPack.mock.calls[0][2]?.(pack, { id: pack.id, message: 'Connection lost' }); });
    expect(state.downloadError).toBe('Download interrupted. Waiting to retry…');
    expect(state.downloading).toBe(true);
    expect(pack.pause).not.toHaveBeenCalled();
    await act(async () => { await state.deletePack(pack.id); });
    expect(deletePack).not.toHaveBeenCalled();
    await act(async () => { await state.deletePack(otherPack.id); });
    expect(deletePack).toHaveBeenCalledWith(otherPack.id);
    expect(state.downloading).toBe(true);

    await act(async () => { await state.pauseDownload(); });
    expect(state.downloading).toBe(false);
    expect(pack.pause).toHaveBeenCalledTimes(1);
    expect(removeListener).toHaveBeenCalledWith(pack.id);
    expect(state.packs[0]).toMatchObject({ id: pack.id, sizeBytes: 5000, resourceCount: 0 });

    addListener.mockImplementationOnce(async (_id, _, onError) => {
      onError(pack, { id: pack.id, message: 'Mapbox tile limit exceeded 6000' });
    });
    await act(async () => { await state.resumePack(pack.id); });
    expect(state.downloading).toBe(false);
    expect(state.downloadError).toBe('Mapbox tile limit exceeded 6000');
    expect(pack.pause).toHaveBeenCalledTimes(2);
    expect(pack.resume).not.toHaveBeenCalled();

    await act(async () => view.unmount());
    await act(async () => { view = create(<Panel />); });
    await act(async () => { state.toggle(); });
    expect(state.packs[0]).toMatchObject({ id: pack.id, sizeBytes: 5000, resourceCount: 0 });
    await act(async () => { await Promise.all([state.resumePack(pack.id), state.resumePack(pack.id)]); });
    expect(state.downloadError).toBeNull();
    expect(state.downloading).toBe(true);
    expect(state.downloadStatus?.percentage).toBe(40);
    expect(getPack).toHaveBeenCalledTimes(2);
    expect(addListener).toHaveBeenCalledTimes(2);
    expect(pack.resume).toHaveBeenCalledTimes(1);
    await act(async () => { createPack.mock.calls[0][1]?.(pack, status); });
    expect(fetch).not.toHaveBeenCalled();
    expect(state.downloading).toBe(true);
    nativeStatus = status;
    await act(async () => { addListener.mock.calls[1][1](pack, status); });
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
    expect(createPack).toHaveBeenCalledTimes(1);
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
    getPack.mockRestore();
    addListener.mockRestore();
    removeListener.mockRestore();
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
    id: 'city', bounds, metadata: { style: 'basic', minZoom: 11, maxZoom: 16 },
    status: async () => ({ id: 'city', state: 'complete', percentage: 100, completedResourceCount: 20,
      completedTileCount: 17, completedResourceSize: 12345, completedTileSize: 10000, requiredResourceCount: 20 }),
    resume: async () => {}, pause: async () => {},
  };
  const listPacks = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue([pack]);
  const createPack = jest.spyOn(OfflineManager, 'createPack').mockResolvedValue({
    ...pack,
    status: async () => ({ ...await pack.status(), state: 'active', percentage: 25 }),
    resume: pack.resume,
    pause: pack.pause,
  });
  let state!: ReturnType<typeof useOfflineMaps>;
  let view!: ReactTestRenderer;

  function Panel() {
    state = useOfflineMaps(mapRef, () => {}, false, 6, 13, true);
    return null;
  }

  try {
    await act(async () => { view = create(<Panel />); });
    expect(state.coverage).toBe('covered');
    await act(async () => { state.updateCoverage([-88.2, 17.49], 18); });
    expect(state.coverage).toBe('covered');
    await act(async () => { state.updateCoverage([-88.2, 17.49], 10); });
    expect(state.coverage).toBe('uncovered');
    await act(async () => { state.updateCoverage([-88.3, 17.49], 13); });
    expect(state.coverage).toBe('uncovered');
    await act(async () => { state.toggle(); });
    await act(async () => { state.selectArea('custom'); });
    expect(state.suggestedLabel).toBe('Belize City');
    await act(async () => { await state.downloadSelectedArea(); });
    expect(createPack.mock.calls[0][0]).toMatchObject({ bounds, minZoom: 11, metadata: { label: 'Belize City', minZoom: 11 } });
  } finally {
    await act(async () => view?.unmount());
    listPacks.mockRestore();
    createPack.mockRestore();
  }
});

it('downloads a named district independently of the camera and blocks duplicates and a country-sized custom area', async () => {
  const getBounds = jest.fn(async (): Promise<LngLatBounds> => [-89.23, 15.88, -87.75, 18.50]);
  const mapRef = { current: { getBounds, getZoom: async () => 7, getCenter: async () => [-88.4, 18.38] } as unknown as MapRef };
  const status: OfflinePackStatus = { id: 'corozal', state: 'inactive', percentage: 10, completedResourceCount: 8,
    completedResourceSize: 5000, completedTileCount: 5, completedTileSize: 3200, requiredResourceCount: 80 };
  const pack: OfflinePack = {
    id: 'corozal', bounds: OFFLINE_DISTRICTS['BZ-CZL'].bounds,
    metadata: { label: 'Corozal', districtId: 'BZ-CZL', style: 'basic', minZoom: 6, maxZoom: DISTRICT_OFFLINE_ZOOM },
    status: async () => status, resume: async () => {}, pause: async () => {},
  };
  const legacy: OfflinePack = {
    ...pack, id: 'city', metadata: { label: 'Existing area', style: 'basic' },
    status: async () => ({ ...status, id: 'city', state: 'complete' }),
    resume: async () => {}, pause: async () => {},
  };
  const list = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue([legacy]);
  const createPack = jest.spyOn(OfflineManager, 'createPack').mockResolvedValue(pack);
  let state!: ReturnType<typeof useOfflineMaps>;
  let view!: ReactTestRenderer;
  function Panel() {
    state = useOfflineMaps(mapRef, () => {}, false, 6, 14, true);
    return null;
  }

  try {
    await act(async () => { view = create(<Panel />); });
    await act(async () => { state.toggle(); });
    expect(state.selection).toBeNull();
    await act(async () => { await state.downloadSelectedArea(); });
    expect(createPack).not.toHaveBeenCalled();

    await act(async () => { state.selectArea('BZ-CZL'); });
    expect(state.estimatedTiles).toBe(3808);
    expect(state.estimatedBytes).toBeNull();
    await act(async () => { await Promise.all([state.downloadSelectedArea(), state.downloadSelectedArea()]); });
    expect(createPack).toHaveBeenCalledTimes(1);
    expect(createPack.mock.calls[0][0]).toMatchObject({
      bounds: OFFLINE_DISTRICTS['BZ-CZL'].bounds, minZoom: 6, maxZoom: DISTRICT_OFFLINE_ZOOM,
      metadata: { label: 'Corozal', districtId: 'BZ-CZL', style: 'basic', maxZoom: DISTRICT_OFFLINE_ZOOM },
    });
    expect(getBounds).not.toHaveBeenCalled();

    list.mockResolvedValue([pack]);
    status.state = 'complete';
    await act(async () => { await state.pauseDownload(); });
    await act(async () => { state.updateCoverage([-88.4, 18.38], 14); });
    expect(state.coverage).toBe('covered');
    await act(async () => { state.updateCoverage([-88.4, 18.38], 15); });
    expect(state.coverage).toBe('zoom-out');
    await act(async () => { await state.downloadSelectedArea(); });
    expect(state.downloadError).toBe('This district is already in your downloads.');

    await act(async () => { state.selectArea('custom'); });
    await act(async () => { await state.downloadSelectedArea(); });
    expect(state.downloadError).toBe('Zoom in to download a smaller area.');
    expect(createPack).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => view?.unmount());
    list.mockRestore();
    createPack.mockRestore();
  }
});

it.each(['create', 'resume'] as const)('finishes a %s download when native status is complete without an event', async action => {
  jest.useFakeTimers();
  const bounds: LngLatBounds = [-88.21, 17.46, -88.17, 17.54];
  const mapRef = { current: { getBounds: async () => bounds, getZoom: async () => 15 } as MapRef };
  const initial: OfflinePackStatus = {
    id: 'map', state: 'active', percentage: 50, completedResourceCount: 1,
    completedTileCount: 1, completedResourceSize: 2000, completedTileSize: 2000, requiredResourceCount: 2,
  };
  const complete: OfflinePackStatus = {
    ...initial, state: 'complete', percentage: 100, completedResourceCount: 2,
  };
  let nativeStatus: OfflinePackStatus = action === 'create' ? complete : initial;
  const pack: OfflinePack = {
    id: 'map', bounds, metadata: { label: 'Belize City', style: 'basic' },
    status: jest.fn(async () => nativeStatus), resume: jest.fn(async () => {}), pause: jest.fn(async () => {}),
  };
  const getPacks = jest.spyOn(OfflineManager, 'getPacks').mockResolvedValue([pack]);
  const createPack = jest.spyOn(OfflineManager, 'createPack').mockResolvedValue(pack);
  const getPack = jest.spyOn(OfflineManager, 'getPack').mockResolvedValue(pack);
  const addListener = jest.spyOn(OfflineManager, 'addListener');
  const stop = jest.spyOn(OfflineManager, 'removeListener');
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ found: 0, hits: [] }),
  } as Response);
  let state!: ReturnType<typeof useOfflineMaps>;
  let view!: ReactTestRenderer;
  function Panel() {
    state = useOfflineMaps(mapRef, () => {}, false, 6, 15);
    return null;
  }
  try {
    await act(async () => { view = create(<Panel />); });
    await act(async () => { state.toggle(); });
    if (action === 'create') {
      await act(async () => { state.selectArea('custom'); });
      await act(async () => { await state.downloadSelectedArea(); });
    } else {
      await act(async () => { await state.resumePack(pack.id); });
      expect(state.downloading).toBe(true);
      await act(async () => { addListener.mock.calls[0][2](pack, { id: pack.id, message: 'Connection lost' }); });
      expect(state.downloadError).toBe('Download interrupted. Waiting to retry…');
      expect(pack.pause).not.toHaveBeenCalled();
      nativeStatus = complete;
      await act(async () => { jest.advanceTimersByTime(2500); });
    }
    expect(state.downloading).toBe(false);
    expect(state.downloadStatus?.state).toBe('complete');
    expect(state.downloadError).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith(pack.id);
    const checked = jest.mocked(pack.status).mock.calls.length;
    await act(async () => { jest.advanceTimersByTime(7500); });
    expect(pack.status).toHaveBeenCalledTimes(checked);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => view?.unmount());
    getPacks.mockRestore();
    createPack.mockRestore();
    getPack.mockRestore();
    addListener.mockRestore();
    stop.mockRestore();
    fetch.mockRestore();
    jest.useRealTimers();
  }
});
