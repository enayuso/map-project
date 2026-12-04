import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { LngLat, MapRef } from '@maplibre/maplibre-react-native';
import { searchNearbyForMap, type SearchResult } from '../search/api';
import { useNearbyPlaces } from './useNearbyPlaces';

jest.mock('../search/api', () => ({ searchNearbyForMap: jest.fn() }));
jest.mock('../errors/logger', () => ({ logError: jest.fn() }));

const search = jest.mocked(searchNearbyForMap);
const first: SearchResult = { id: 'first', kind: 'poi', name: 'First stop', subtitle: '', lat: 17.50, lon: -88.19 };
const next: SearchResult = { ...first, id: 'next', name: 'Next stop', lat: 18.08, lon: -88.56 };
type NearbyResponse = Awaited<ReturnType<typeof searchNearbyForMap>>;

function pendingResult() {
  let resolve!: (value: NearbyResponse) => void;
  const promise = new Promise<NearbyResponse>(done => { resolve = done; });
  return { promise, resolve };
}

let state!: ReturnType<typeof useNearbyPlaces>;
let tree: ReactTestRenderer;
let getCenter: jest.Mock<Promise<LngLat>, []>;

beforeEach(async () => {
  jest.useFakeTimers();
  search.mockReset();
  getCenter = jest.fn(async (): Promise<LngLat> => [-88.19, 17.50]);
  const map = { current: { getCenter } as unknown as MapRef };
  function Probe() {
    state = useNearbyPlaces(map, 5);
    return null;
  }
  await act(async () => { tree = create(<Probe />); });
});

afterEach(async () => {
  await act(async () => tree.unmount());
  jest.useRealTimers();
});

it('keeps the old pins during a same-category refresh and waits before showing a loading indicator', async () => {
  search.mockResolvedValueOnce({ places: [first], downloaded: false });
  await act(async () => { await state.load('cafe'); });
  expect(state.results).toMatchObject([first]);
  expect(state.showLoading).toBe(false);

  const response = pendingResult();
  getCenter.mockResolvedValueOnce([-88.56, 18.08]);
  search.mockReturnValueOnce(response.promise);
  await act(async () => { void state.load('cafe'); });
  expect(search).toHaveBeenLastCalledWith('cafe', { lon: -88.56, lat: 18.08 }, 5, expect.any(Object));
  expect(state.results).toMatchObject([first]);
  expect(state.loading).toBe(true);
  await act(async () => { jest.advanceTimersByTime(299); });
  expect(state.showLoading).toBe(false);
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(state.showLoading).toBe(true);
  expect(state.results).toMatchObject([first]);

  await act(async () => { response.resolve({ places: [next], downloaded: false }); });
  expect(state.results).toMatchObject([{ ...next, distanceKm: 0 }]);
  expect(state.showLoading).toBe(false);
});

it('keeps the previous downloaded results on failure and clears them after an empty retry', async () => {
  search.mockResolvedValueOnce({ places: [first], downloaded: true });
  await act(async () => { await state.load('cafe'); });
  search.mockRejectedValueOnce(new Error('No connection'));
  await act(async () => { await state.load('cafe'); });
  expect(state).toMatchObject({ results: [expect.objectContaining(first)], downloaded: true, failed: true, loading: false });

  search.mockResolvedValueOnce({ places: [], downloaded: false });
  await act(async () => { await state.load('cafe'); });
  expect(state).toMatchObject({ results: [], downloaded: false, failed: false, loading: false });
});

it('can show new downloaded matches while waiting and prevents replaced or cleared searches from publishing', async () => {
  const firstRequest = pendingResult();
  search.mockReturnValueOnce(firstRequest.promise);
  await act(async () => { void state.load('cafe'); });
  const cafe = search.mock.calls[0][3];
  await act(async () => { cafe?.onDownloaded?.([first]); });
  expect(state).toMatchObject({ results: [expect.objectContaining(first)], downloaded: true, loading: true });
  await act(async () => { jest.advanceTimersByTime(300); });
  expect(state.showLoading).toBe(true);

  const latest = pendingResult();
  search.mockReturnValueOnce(latest.promise);
  await act(async () => { void state.load('restaurant'); });
  expect(cafe?.signal?.aborted).toBe(true);
  expect(state).toMatchObject({ category: 'restaurant', results: [], downloaded: false });
  expect(state.showLoading).toBe(false);
  await act(async () => { firstRequest.resolve({ places: [first], downloaded: false }); });
  expect(state).toMatchObject({ category: 'restaurant', results: [], loading: true });

  await act(async () => state.clear());
  await act(async () => { latest.resolve({ places: [next], downloaded: false }); });
  expect(state).toMatchObject({ category: null, results: [], loading: false });
});
