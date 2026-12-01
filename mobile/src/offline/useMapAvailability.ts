import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { MARTIN_URL } from '../config';
import { withRequestTimeout } from '../network/request';

export function useMapAvailability() {
  const [unavailable, setUnavailable] = useState(false);
  const checkRef = useRef<() => void>(() => {});

  useEffect(() => {
    let active = AppState.currentState === 'active' || AppState.currentState == null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | undefined;

    const check = async () => {
      if (!active || request) return;
      clearTimeout(timer);
      const controller = new AbortController();
      request = controller;
      let reachable = false;
      try {
        const response = await withRequestTimeout(signal => fetch(`${MARTIN_URL}/health`, {
          signal,
          headers: { 'Cache-Control': 'no-cache' },
        }), 2500, controller.signal);
        reachable = response.ok;
      } catch {
        // Allow the native map to keep rendering cached resources.
      } finally {
        if (request === controller) request = undefined;
      }
      if (controller.signal.aborted || !active) return;
      setUnavailable(!reachable);
      timer = setTimeout(check, reachable ? 60_000 : 12_000);
    };

    checkRef.current = check;
    timer = setTimeout(check, 500);
    const subscription = AppState.addEventListener('change', state => {
      active = state === 'active';
      if (active) check();
      else {
        clearTimeout(timer);
        request?.abort();
        request = undefined;
      }
    });
    return () => {
      checkRef.current = () => {};
      active = false;
      clearTimeout(timer);
      request?.abort();
      subscription.remove();
    };
  }, []);

  const check = useCallback(() => checkRef.current(), []);
  return { unavailable, check };
}
