import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { fetchAirQuality, fetchCurrentWeather, type AirQuality, type CurrentWeather, type TempUnit } from './api';
import { getTempUnitPreference, setTempUnitPreference } from './tempUnitPreference';
import { reverseGeocode } from '../search/api';
import { mapScale } from '../map/zoom';
import { haversineKm } from '../categories/categories';
import basicStyle from '../styles/basic.json';

const CACHE_AGE = 12 * 60_000;
const REFRESH_INTERVAL = 15 * 60_000;
const NEARBY_FORECAST_DEGREES = 0.035;
type Center = readonly [number, number];
const towns = basicStyle.sources['regional-context'].data.features.flatMap(feature => {
  if (feature.properties.kind !== 'town' || feature.geometry.type !== 'Point' || !feature.properties.name) return [];
  const [lon, lat] = feature.geometry.coordinates as number[];
  const name = feature.properties.name === 'Orange Walk' ? 'Orange Walk Town' : feature.properties.name;
  return [{ name, lon, lat }];
});

function weatherCell([lon, lat]: Center): Center {
  // Weather models cover several kilometres. Deduplicate small viewport moves.
  return [Math.round(lon * 50) / 50, Math.round(lat * 50) / 50];
}

function locationKey([lon, lat]: Center) {
  // Resolve the label from the actual map center and cache nearby lookups.
  return `${Math.round(lon * 200)},${Math.round(lat * 200)}`;
}

function inWeatherRange(zoom: number, latitude: number) {
  return mapScale(zoom, latitude, 'km').unit === 'm';
}

function nearbyTown([lon, lat]: Center): string | undefined {
  let nearest: string | undefined;
  let limitKm = 3;
  for (const town of towns) {
    const distance = haversineKm({ lon, lat }, town);
    if (distance < limitKm) {
      nearest = town.name;
      limitKm = distance;
    }
  }
  return nearest;
}

type Snapshot = {
  weather?: CurrentWeather;
  air?: AirQuality;
  loadedAt?: number;
  failed?: boolean;
  airUnavailable?: boolean;
};

export function useWeather(
  initialCenter: Center,
  closeUtilityPanels: () => void,
  { enabled, allowAirQuality, browsing, initialZoom }: {
    enabled: boolean; allowAirQuality: boolean; browsing: boolean; initialZoom: number;
  },
) {
  const [target, setTarget] = useState(initialCenter);
  const latestCenter = useRef(initialCenter);
  const [inRange, setInRange] = useState(() => inWeatherRange(initialZoom, initialCenter[1]));
  const cache = useRef(new Map<string, Snapshot>());
  const places = useRef(new Map<string, string>());
  const lastAvailable = useRef<{ center: Center; data: Snapshot } | null>(null);
  const [snapshot, setSnapshot] = useState<{ key: string; data: Snapshot }>({ key: '', data: {} });
  const [location, setLocation] = useState<{ key: string; name?: string }>({ key: '' });
  const [visible, setVisible] = useState(false);
  const [foreground, setForeground] = useState(() => AppState.currentState == null || AppState.currentState === 'active');
  const [tempUnit, setTempUnit] = useState<TempUnit>('C');
  const [revision, setRevision] = useState(0);
  const lastManualRevision = useRef(0);
  const [lon, lat] = weatherCell(target);
  const key = `${lon},${lat}`;
  const placeKey = locationKey(target);
  const townName = useMemo(() => nearbyTown(target), [target]);
  const polling = enabled && foreground && inRange && (browsing || visible);
  const syncCenter = useCallback(() => {
    const next = latestCenter.current;
    const nextCell = weatherCell(next);
    setTarget(previous => locationKey(previous) === locationKey(next) &&
      weatherCell(previous).every((value, index) => value === nextCell[index]) ? previous : next);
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
    const previous = lastAvailable.current;
    if (!data.air && previous && Math.hypot(previous.center[0] - lon, previous.center[1] - lat) <= NEARBY_FORECAST_DEGREES) {
      data.air = previous.data.air;
    }
    const manual = revision !== lastManualRevision.current;
    lastManualRevision.current = revision;

    const publish = (changes: Partial<Snapshot>) => {
      if (controller.signal.aborted) return;
      data = { ...data, ...changes };
      if (data.weather) lastAvailable.current = { center: [lon, lat], data };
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
    if (!polling) return;
    const cached = places.current.get(placeKey);
    if (cached) {
      setLocation({ key: placeKey, name: cached });
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void reverseGeocode(target[1], target[0], controller.signal).then(place => {
        if (controller.signal.aborted) return;
        const name = place.locality || townName || place.name;
        if (name) {
          if (places.current.size >= 32) {
            const oldest = places.current.keys().next();
            if (!oldest.done) places.current.delete(oldest.value);
          }
          places.current.set(placeKey, name);
          setLocation({ key: placeKey, name });
        }
      }).catch(() => {});
    }, 350);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [polling, placeKey, target, townName]);

  const data = enabled && inRange && snapshot.key === key ? snapshot.data : {};
  const previous = lastAvailable.current;
  const nearby = enabled && inRange && previous &&
    Math.hypot(previous.center[0] - lon, previous.center[1] - lat) <= NEARBY_FORECAST_DEGREES ? previous.data : undefined;
  const weather = data.weather ?? nearby?.weather ?? null;
  const toggle = () => {
    if (!enabled || !inRange) return;
    if (visible) {
      setVisible(false);
      return;
    }
    closeUtilityPanels();
    syncCenter();
    setVisible(true);
  };

  return {
    visible: enabled && inRange && visible,
    available: enabled && inRange,
    toggle,
    close: () => setVisible(false),
    loading: enabled && inRange && !weather && !data.failed,
    weather,
    widgetWeather: enabled ? previous?.data.weather ?? null : null,
    air: !allowAirQuality || data.airUnavailable ? undefined : data.air ?? nearby?.air,
    failed: Boolean(data.failed),
    locationName: location.key === placeKey ? location.name ?? townName : townName,
    tempUnit,
    refresh: () => setRevision(value => value + 1),
    toggleTempUnit: () => {
      const unit = tempUnit === 'C' ? 'F' : 'C';
      setTempUnit(unit);
      void setTempUnitPreference(unit);
    },
    onMapZoom: (zoom: number, latitude: number) => {
      if (inRange && !inWeatherRange(zoom, latitude)) setInRange(false);
    },
    onMapSettled: (center: Center, zoom: number) => {
      latestCenter.current = center;
      const allowed = inWeatherRange(zoom, center[1]);
      setInRange(allowed);
      if (!allowed) setVisible(false);
      if (allowed && browsing && !visible) syncCenter();
    },
  };
}
