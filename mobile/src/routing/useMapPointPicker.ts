import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { MapRef } from '@maplibre/maplibre-react-native';
import { reverseGeocode, type SearchResult } from '../search/api';

type Field = 'origin' | 'destination';
type Center = readonly [number, number];
type Pick = { field: Field; moving: boolean; preview: SearchResult | null };

export function useMapPointPicker(map: RefObject<MapRef | null>) {
  const active = useRef<Pick | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<AbortController | null>(null);
  const [field, setField] = useState<Field | null>(null);
  const [preview, setPreview] = useState<SearchResult | null>(null);
  const [loading, setLoading] = useState(false);

  const cancelPending = useCallback(() => {
    clearTimeout(timer.current);
    pending.current?.abort();
    pending.current = null;
  }, []);
  useEffect(() => cancelPending, [cancelPending]);

  const invalidate = (pick: Pick) => {
    cancelPending();
    pick.preview = null;
    setPreview(null);
    setLoading(true);
  };

  const lookup = (pick: Pick, center: Center | Promise<Center> | undefined, delay: number) => {
    invalidate(pick);
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const resolve = async () => {
      try {
        const point = await center;
        if (!point || signal.aborted) return;
        const result = await reverseGeocode(point[1], point[0], signal);
        if (signal.aborted) return;
        pick.preview = result;
        setPreview(result);
      } catch {
        // The pin stays visible while the user tries a different address.
      } finally {
        if (!signal.aborted) {
          pending.current = null;
          setLoading(false);
        }
      }
    };
    if (delay) timer.current = setTimeout(resolve, delay);
    else void resolve();
  };

  const open = (nextField: Field) => {
    const pick: Pick = { field: nextField, moving: false, preview: null };
    active.current = pick;
    setField(nextField);
    lookup(pick, map.current?.getCenter(), 0);
  };

  const close = () => {
    active.current = null;
    cancelPending();
    setField(null);
    setPreview(null);
    setLoading(false);
  };

  const onMove = () => {
    const pick = active.current;
    if (!pick || pick.moving) return;
    pick.moving = true;
    invalidate(pick);
  };

  const onSettle = (center: Center) => {
    const pick = active.current;
    if (!pick) return;
    pick.moving = false;
    lookup(pick, center, 300);
  };

  const confirm = () => {
    const pick = active.current;
    if (!pick?.preview) return null;
    const selected = { field: pick.field, place: pick.preview };
    close();
    return selected;
  };

  return { field, preview, loading, open, close, onMove, onSettle, confirm };
}
