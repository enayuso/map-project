import React from 'react';
import { NativeModules } from 'react-native';
import type { MapRef } from '@maplibre/maplibre-react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useMapLaunchMetric } from './useMapLaunchMetric';

it('samples the final frame when it arrives inside the throttled interval', async () => {
  jest.useFakeTimers();
  const previousModule = NativeModules.MapPerformanceModule;
  const recordFirstUsableMap = jest.fn();
  NativeModules.MapPerformanceModule = { recordFirstUsableMap };
  const queryRenderedFeatures = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ type: 'Feature' }]);
  const mapRef = { current: { queryRenderedFeatures } as unknown as MapRef };
  let report: ReturnType<typeof useMapLaunchMetric>;
  let view: ReactTestRenderer | undefined;
  function Map() {
    report = useMapLaunchMetric(mapRef);
    return null;
  }

  try {
    await act(async () => { view = create(<Map />); });
    await act(async () => { report?.(); jest.advanceTimersByTime(0); });
    expect(queryRenderedFeatures).toHaveBeenCalledTimes(1);
    expect(recordFirstUsableMap).not.toHaveBeenCalled();

    await act(async () => { report?.(); jest.advanceTimersByTime(150); });
    expect(queryRenderedFeatures).toHaveBeenCalledTimes(2);
    expect(recordFirstUsableMap).toHaveBeenCalledTimes(1);
    expect(report).toBeUndefined();
  } finally {
    await act(async () => view?.unmount());
    NativeModules.MapPerformanceModule = previousModule;
    jest.useRealTimers();
  }
});
