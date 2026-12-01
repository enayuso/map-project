import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { CameraRef, MapRef, ViewStateChangeEvent } from '@maplibre/maplibre-react-native';
import { useMapZoom } from './useMapZoom';
import { mapScale, zoomStep } from './zoom';

function region(zoom: number, userInteraction = false): ViewStateChangeEvent {
  return { zoom, userInteraction, center: [-88.19, 17.5], bearing: 0, pitch: 0, bounds: [-89, 16, -87, 18], animated: true };
}

it('accumulates button taps before the previous native animation settles and accepts a later gesture', async () => {
  const zoomTo = jest.fn();
  const camera = { current: { zoomTo } as unknown as CameraRef };
  const map = { current: null as MapRef | null };
  let controls!: ReturnType<typeof useMapZoom>;
  function Harness() {
    controls = useMapZoom(camera, map, 13, 7, 16, true);
    return null;
  }

  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => { root = TestRenderer.create(<Harness />); });
  await act(async () => {
    controls.step(1);
    controls.onRegionChanged(region(13.5));
    controls.step(1);
    controls.step(1);
    controls.step(1);
  });
  expect(zoomTo.mock.calls.map(([target]) => target)).toEqual([14, 15, 16]);
  expect(controls.canZoomIn).toBe(false);
  await act(async () => {
    controls.onRegionChanged(region(12, true));
    controls.step(-1);
  });
  expect(zoomTo).toHaveBeenLastCalledWith(11, { duration: 0 });
  expect(controls.scale).toEqual({ zoom: 12, latitude: 17.5 });
  await act(async () => { root.unmount(); });
});

it('applies fractional zoom limits and produces a smaller scale distance after zooming in', () => {
  expect(zoomStep(7.3, -1, 7, 19)).toBe(7);
  expect(zoomStep(18.4, 1, 7, 19)).toBe(19);
  expect(mapScale(13, 17.5, 'km')).toMatchObject({ distance: 500, unit: 'm' });
  expect(mapScale(15, 17.5, 'km')).toMatchObject({ distance: 200, unit: 'm' });
  expect(mapScale(10, 17.5, 'mi').unit).toBe('mi');
  expect(mapScale(15, 17.5, 'mi').unit).toBe('ft');
});
