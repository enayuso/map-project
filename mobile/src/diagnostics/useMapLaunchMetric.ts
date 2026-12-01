import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { NativeModules } from 'react-native';
import type { MapRef } from '@maplibre/maplibre-react-native';

const PLACE_LABEL_LAYERS = ['place-labels-major', 'place-labels-town', 'place-labels-village', 'place-labels-minor'];
const SAMPLE_INTERVAL_MS = 150;
const STARTUP_WINDOW_MS = 20_000;

export function useMapLaunchMetric(mapRef: RefObject<MapRef | null>) {
  const [observing, setObserving] = useState(true);
  const checking = useRef(false);
  const nextSample = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!observing) return;
    const timer = setTimeout(() => setObserving(false), STARTUP_WINDOW_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(pending.current);
      pending.current = undefined;
    };
  }, [observing]);

  const report = useCallback(() => {
    if (!observing || pending.current !== undefined) return;
    const sample = async () => {
      if (checking.current) {
        pending.current = setTimeout(sample, SAMPLE_INTERVAL_MS);
        return;
      }
      pending.current = undefined;
      const map = mapRef.current;
      if (!map) return;
      nextSample.current = Date.now() + SAMPLE_INTERVAL_MS;
      checking.current = true;
      try {
        // Usable cached labels may appear while other tiles are still pending.
        const features = await map.queryRenderedFeatures({ layers: PLACE_LABEL_LAYERS });
        if (features.length > 0) {
          NativeModules.MapPerformanceModule?.recordFirstUsableMap();
          setObserving(false);
        }
      } catch {
        // The native view may change style or be removed during the query.
      } finally {
        checking.current = false;
      }
    };
    // Keep the latest frame eligible even if MapLibre stops rendering at idle.
    pending.current = setTimeout(sample, Math.max(0, nextSample.current - Date.now()));
  }, [mapRef, observing]);

  return observing ? report : undefined;
}
