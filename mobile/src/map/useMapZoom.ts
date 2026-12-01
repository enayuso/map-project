import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CameraRef, MapRef, ViewStateChangeEvent } from '@maplibre/maplibre-react-native';
import { ZOOM_EPSILON, zoomStep } from './zoom';

export function useMapZoom(
  camera: RefObject<CameraRef | null>,
  map: RefObject<MapRef | null>,
  initialZoom: number,
  min: number,
  max: number,
  reduceMotion: boolean,
) {
  const [zoom, setZoom] = useState(initialZoom);
  const [scale, setScale] = useState<{ zoom: number; latitude: number } | null>(null);
  const actualZoom = useRef(initialZoom);
  const pending = useRef<{ zoom: number } | null>(null);
  const reconcileTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scaleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => {
    clearTimeout(reconcileTimer.current);
    clearTimeout(scaleTimer.current);
    pending.current = null;
  }, []);

  function onRegionChanged(event: ViewStateChangeEvent) {
    const changed = Math.abs(event.zoom - actualZoom.current) > ZOOM_EPSILON;
    actualZoom.current = event.zoom;
    if (!pending.current || event.userInteraction || Math.abs(event.zoom - pending.current.zoom) < ZOOM_EPSILON) {
      pending.current = null;
      clearTimeout(reconcileTimer.current);
      setZoom(event.zoom);
    }
    if (changed || event.pitch > 1) {
      clearTimeout(scaleTimer.current);
      // At an oblique angle a single viewport-wide scale is misleading.
      setScale(event.pitch > 1 ? null : { zoom: event.zoom, latitude: event.center[1] });
      scaleTimer.current = setTimeout(() => setScale(null), 2600);
    }
  }

  function step(direction: 1 | -1) {
    if (!camera.current) return;
    const from = pending.current?.zoom ?? actualZoom.current;
    const target = zoomStep(from, direction, min, max);
    if (from === target) return;
    const command = { zoom: target };
    pending.current = command;
    setZoom(target);
    const duration = reduceMotion ? 0 : 220;
    camera.current.zoomTo(target, { duration });
    clearTimeout(reconcileTimer.current);
    reconcileTimer.current = setTimeout(() => {
      // A following camera or another camera action can interrupt a zoom.
      // Reconcile only if this is still the most recent outstanding tap.
      const finish = (reportedZoom: number) => {
        if (pending.current !== command) return;
        pending.current = null;
        actualZoom.current = reportedZoom;
        setZoom(reportedZoom);
      };
      const view = map.current;
      if (view) {
        void view.getViewState().then(
          state => finish(state.zoom),
          () => finish(actualZoom.current),
        );
      } else finish(actualZoom.current);
    }, duration + 120);
  }

  return { step, onRegionChanged, scale, canZoomIn: zoom < max - ZOOM_EPSILON, canZoomOut: zoom > min + ZOOM_EPSILON };
}
