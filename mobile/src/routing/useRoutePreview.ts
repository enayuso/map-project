import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchRoutes, type Costing, type LatLon, type RouteResult } from './api';

type Inputs = {
  origin: LatLon | null;
  destination: LatLon | null;
  costing: Costing;
  preferPaved: boolean;
  language: string;
  alternatives: boolean;
  enabled: boolean;
  onRoutes: (routes: RouteResult[]) => void;
};

export function useRoutePreview({
  origin, destination, costing, preferPaved, language, alternatives, enabled, onRoutes,
}: Inputs) {
  const pending = useRef<AbortController | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setLoading(false);
    setError(null);
  }, []);

  const retry = useCallback(() => {
    if (enabled && origin && destination && error && !loading) {
      setAttempt(current => current + 1);
    }
  }, [enabled, origin, destination, error, loading]);

  useEffect(() => {
    if (!enabled || !origin || !destination) {
      cancel();
      if (enabled) onRoutes([]);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError(null);
    onRoutes([]);
    fetchRoutes(origin, destination, costing, {
      signal: controller.signal,
      preferPaved,
      language,
      ...(alternatives ? { alternates: 2 } : {}),
    })
      .then(routes => {
        if (!controller.signal.aborted) onRoutes(routes);
      })
      .catch(e => {
        if (!controller.signal.aborted) {
          setError(e instanceof Error && e.message === 'Valhalla 400'
            ? 'No route found between these points.'
            : 'Could not fetch route.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [origin, destination, costing, preferPaved, language, alternatives, enabled, onRoutes, cancel, attempt]);

  return { loading, error, cancel, retry };
}
