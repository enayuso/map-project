import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { fetchAirQuality, fetchCurrentWeather, type AirQuality, type CurrentWeather, type TempUnit } from './api';
import { getTempUnitPreference, setTempUnitPreference } from './tempUnitPreference';
import { reverseGeocode } from '../search/api';

const CACHE_AGE = 12 * 60_000;
const REFRESH_INTERVAL = 15 * 60_000;

function weatherCell([lon, lat]: readonly [number, number]): [number, number] {
  // Weather models cover several kilometres. Deduplicate small viewport moves.
  return [Math.round(lon * 50) / 50, Math.round(lat * 50) / 50];
}

type Snapshot = {
  weather?: CurrentWeather;
  air?: AirQuality;
  loadedAt?: number;
  failed?: boolean;
  airUnavailable?: boolean;
};

export function useWeather(
  initialCenter: readonly [number, number],
  closeUtilityPanels: () => void,
  { enabled, allowAirQuality, browsing }: { enabled: boolean; allowAirQuality: boolean; browsing: boolean },
) {
  const [[lon, lat], setCenter] = useState(() => weatherCell(initialCenter));
  const latestCenter = useRef(initialCenter);
  const cache = useRef(new Map<string, Snapshot>());
  const [snapshot, setSnapshot] = useState<{ key: string; data: Snapshot }>({ key: '', data: {} });
  const [location, setLocation] = useState<{ key: string; name?: string }>({ key: '' });
  const [visible, setVisible] = useState(false);
  const [foreground, setForeground] = useState(() => AppState.currentState == null || AppState.currentState === 'active');
  const [tempUnit, setTempUnit] = useState<TempUnit>('C');
  const [revision, setRevision] = useState(0);
  const lastManualRevision = useRef(0);
  const key = `${lon},${lat}`;
  const polling = enabled && foreground && (browsing || visible);
  const syncCenter = useCallback(() => {
    const next = weatherCell(latestCenter.current);
    setCenter(previous => previous[0] === next[0] && previous[1] === next[1] ? previous : next);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    setForeground(AppState.currentState == null || AppState.currentState === 'active');
    return () => subscription.remove();
  }, [enabled]);

  useEffect(() => {
    if (polling && !visible) syncCenter();
  }, [polling, syncCenter, visible]);

  useEffect(() => {
    let active = true;
    void getTempUnitPreference().then(value => { if (active) setTempUnit(value); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!polling) return;
    const controller = new AbortController();
    let data = { ...cache.current.get(key), failed: false };
    const manual = revision !== lastManualRevision.current;
    lastManualRevision.current = revision;

    const publish = (changes: Partial<Snapshot>) => {
      if (controller.signal.aborted) return;
      data = { ...data, ...changes };
      setSnapshot({ key, data });
    };
    publish({});
    const load = () => {
      publish({ failed: false });
      void fetchCurrentWeather(lat, lon, controller.signal).then(weather => {
        publish({ weather, loadedAt: Date.now() });
        if (controller.signal.aborted) return;
        if (cache.current.size >= 12 && !cache.current.has(key)) {
          const oldest = cache.current.keys().next();
          if (!oldest.done) cache.current.delete(oldest.value);
        }
        cache.current.set(key, data);
      }).catch(() => {
        // An unavailable network is expected while browsing a downloaded map.
        publish({ failed: true });
      });
      if (!allowAirQuality) return;
      void fetchAirQuality(lat, lon, controller.signal).then(air => {
        publish({ air, airUnavailable: air.pm10 == null && air.pm25 == null });
        if (!controller.signal.aborted && cache.current.has(key)) {
          cache.current.set(key, { ...cache.current.get(key), air: data.air, airUnavailable: data.airUnavailable });
        }
      }).catch(() => publish({ airUnavailable: !data.air }));
    };

    const pending = manual || Date.now() - (data.loadedAt ?? 0) > CACHE_AGE
      ? setTimeout(load, manual ? 0 : 450)
      : undefined;
    const interval = setInterval(load, REFRESH_INTERVAL);
    return () => {
      controller.abort();
      clearTimeout(pending);
      clearInterval(interval);
    };
  }, [allowAirQuality, polling, key, lat, lon, revision]);

  useEffect(() => {
    if (!visible || !polling) return;
    const controller = new AbortController();
    void reverseGeocode(lat, lon, controller.signal).then(place => {
      if (!controller.signal.aborted) setLocation({ key, name: place.locality });
    }).catch(() => {});
    return () => controller.abort();
  }, [polling, key, lat, lon, visible]);

  const data = enabled && snapshot.key === key ? snapshot.data : {};
  const toggle = () => {
    if (!enabled) return;
    if (visible) {
      setVisible(false);
      return;
    }
    closeUtilityPanels();
    syncCenter();
    setVisible(true);
  };

  return {
    visible: enabled && visible,
    toggle,
    close: () => setVisible(false),
    loading: enabled && !data.weather && !data.failed,
    weather: data.weather ?? null,
    air: !allowAirQuality || data.airUnavailable ? undefined : data.air,
    failed: Boolean(data.failed),
    locationName: location.key === key ? location.name : undefined,
    tempUnit,
    refresh: () => setRevision(value => value + 1),
    toggleTempUnit: () => {
      const unit = tempUnit === 'C' ? 'F' : 'C';
      setTempUnit(unit);
      void setTempUnitPreference(unit);
    },
    onMapSettled: (center: readonly [number, number]) => {
      latestCenter.current = center;
      if (polling && browsing && !visible) syncCenter();
    },
  };
}
