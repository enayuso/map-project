import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { MapRef } from '@maplibre/maplibre-react-native';
import { reverseGeocode, type SearchResult } from '../search/api';
import { useMapPointPicker } from './useMapPointPicker';

jest.mock('../search/api', () => ({ reverseGeocode: jest.fn() }));

it('only confirms a result from the current settled map center', async () => {
  jest.useFakeTimers();
  const first: SearchResult = { id: 'old', name: 'Old point', subtitle: '', lon: -88.19, lat: 17.49, kind: 'place' };
  const next = { ...first, id: 'new', name: 'New point', lon: -88.2, lat: 17.52 };
  const reverse = jest.mocked(reverseGeocode)
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(next);
  const map = { current: { getCenter: async () => [first.lon, first.lat] } as MapRef };
  let picker!: ReturnType<typeof useMapPointPicker>;
  let view: ReactTestRenderer | undefined;
  function Probe() {
    picker = useMapPointPicker(map);
    return null;
  }
  try {
    await act(async () => { view = create(<Probe />); });
    await act(async () => picker.open('destination'));
    expect(picker.preview).toEqual(first);
    await act(async () => {
      picker.onMove();
      expect(picker.confirm()).toBeNull();
      picker.onSettle([next.lon, next.lat]);
      expect(picker.confirm()).toBeNull();
    });
    await act(async () => { await jest.advanceTimersByTimeAsync(300); });
    await act(async () => expect(picker.confirm()).toEqual({ field: 'destination', place: next }));
    expect(picker.field).toBeNull();
  } finally {
    await act(async () => view?.unmount());
    reverse.mockReset();
    jest.useRealTimers();
  }
});
