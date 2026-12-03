/**
 * Live turn-by-turn navigation session (extracted from App.tsx).
 *
 * Progress is measured *along the route* (see routeProgress.ts): the next turn and
 * its distance, remaining distance/time, arrival and the posted speed limit all
 * come from where the user is on the route polyline, and leaving the route is
 * detected and — if the `rerouting` flag is on — answered with a fresh route from
 * the current position. The reroute calls the routing API directly rather than
 * going through App's origin/destination effect, so the camera does not jump to a
 * "fit the whole route" view in the middle of a drive.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { CameraRef, useCurrentPosition } from '@maplibre/maplibre-react-native';
import { locationFixLifetimeMs } from '../map/locationFix';
import { fetchRoute, type Costing, type LatLon, type RouteResult } from './api';
import { gpsSpeedToMph, type UpcomingManeuver } from './navigation';
import {
  bearingBetween,
  buildRouteGeometry,
  INITIAL_PROGRESS,
  shapeIndexAtAlong,
  stepProgress,
  tripMetrics,
  type LonLat,
  type OffRouteParams,
  type ProgressState,
} from './routeProgress';
import { fetchSpeedLimits, limitAtShapeIndex, type SpeedSegment } from './speedLimits';
import { logError } from '../errors/logger';
import { translate } from '../i18n/translate';
import { tripSummary, type TripSummary } from './tripSummary';
import { INITIAL_SPEED_WARN, stepSpeedWarning, type SpeedWarnState } from '../voice/speedWarning';
import { setKeepScreenOn, setNavLocationInterval, stopNavNotificationAfterArrival, useNavLocation } from './androidNavNotification';
import { ARRIVAL_GRACE_MS, desiredIntervalMs, nextStationarySince } from './navPowerPolicy';
import type { RemoteConfig } from '../remoteConfig/types';
import { useVoiceGuidance } from '../voice/useVoiceGuidance';
import type { RouteDisplayProgress } from './routeDisplay';

type Args = {
  route: RouteResult | null;
  /** Replaces the active route (used by rerouting). */
  setRoute: (route: RouteResult) => void;
  destination: LatLon | null;
  preferPaved: boolean;
  currentPosition: ReturnType<typeof useCurrentPosition>;
  costing: Costing;
  lang: 'en' | 'es';
  config: RemoteConfig;
  locationEnabled: boolean;
  setLocationEnabled: (on: boolean) => void;
  cameraRef: RefObject<CameraRef | null>;
  reduceMotion: boolean;
};

export type GuidanceStatus = 'waiting' | 'offRoute' | 'ready';

export type NavigationSession = {
  guidanceStatus: GuidanceStatus;
  active: boolean;
  displayProgress: RouteDisplayProgress | null;
  start: () => void;
  end: () => void;
  upcoming: UpcomingManeuver | null;
  arrived: boolean;
  /** Distance/time/average speed once arrived; null before. */
  summary: TripSummary | null;
  remainingTrip: { distanceKm: number; durationMin: number } | null;
  /** Wall-clock estimate for arrival, from the projected remaining time. */
  arrivalTime: Date | null;
  speedMph: number | null;
  speedLimitMph: number | null;
  /** True while a reroute request is in flight. */
  rerouting: boolean;
  /** Increments each time a new route replaced the old one because the user left it. */
  rerouteCount: number;
  voice: ReturnType<typeof useVoiceGuidance>;
};

export function offRouteParams(costing: Costing, c: RemoteConfig['navigation']): OffRouteParams {
  return {
    toleranceM: costing === 'auto' ? c.offRouteDriveM : costing === 'bicycle' ? c.offRouteBikeM : c.offRouteWalkM,
    misses: c.offRouteMisses,
    minOffMs: c.offRouteMinSeconds * 1000,
    arrivalM: costing === 'auto' ? c.arrivalDriveM : c.arrivalWalkM,
  };
}

export function useNavigationSession({
  route,
  setRoute,
  destination,
  preferPaved,
  currentPosition,
  costing,
  lang,
  config,
  locationEnabled,
  setLocationEnabled,
  cameraRef,
  reduceMotion,
}: Args): NavigationSession {
  const [active, setActive] = useState(false);
  const [arrivedRoute, setArrivedRoute] = useState<RouteResult | null>(null);
  const [guidance, setGuidance] = useState<{ route: RouteResult; status: GuidanceStatus } | null>(null);
  const [progress, setProgress] = useState<ProgressState>(INITIAL_PROGRESS);
  const progressRef = useRef<ProgressState>(INITIAL_PROGRESS);
  const progressRoute = useRef<RouteResult | null>(null);
  const [rerouting, setRerouting] = useState(false);
  const [rerouteCount, setRerouteCount] = useState(0);
  const pendingReroute = useRef<AbortController | null>(null);
  const rerouteRef = useRef({ lastAt: 0, failures: 0 });
  useEffect(() => () => pendingReroute.current?.abort(), []);
  const prevFixRef = useRef<{ lat: number; lon: number } | null>(null);

  const geometry = useMemo(() => (route ? buildRouteGeometry(route.geometry.coordinates as LonLat[]) : null), [route]);

  // A new trip or a new route (including a reroute) starts progress from the beginning.
  useEffect(() => {
    progressRef.current = INITIAL_PROGRESS;
    progressRoute.current = null;
    setProgress(INITIAL_PROGRESS);
    setGuidance(null);
    setArrivedRoute(null);
  }, [route, active]);

  // Screen stays on for the whole trip (a dimming screen mid-navigation is a real hazard).
  useEffect(() => {
    if (!active) return;
    setKeepScreenOn(true);
    return () => setKeepScreenOn(false);
  }, [active]);

  // Position source: on Android, a native listener that keeps running with the app in the
  // background (MapLibre's pauses with the activity); the MapLibre fix everywhere else and
  // until the first native fix arrives.
  const navFix = useNavLocation(active);
  const nativeIsNewer = navFix && navFix.timeMs >= (currentPosition?.timestamp ?? 0);
  const fix = nativeIsNewer ? navFix : null;
  const lat = fix?.lat ?? currentPosition?.coords.latitude;
  const lon = fix?.lon ?? currentPosition?.coords.longitude;
  const timestamp = fix?.timeMs ?? currentPosition?.timestamp;
  const accuracy = fix ? fix.accuracyM : currentPosition?.coords.accuracy;
  const speed = fix ? fix.speedMps : currentPosition?.coords.speed;

  useEffect(() => {
    if (!active || !geometry || !route) return;
    const remainingLifetime = locationFixLifetimeMs(timestamp, accuracy);
    if (lat == null || lon == null || timestamp == null || remainingLifetime <= 0) {
      setGuidance({ route, status: 'waiting' });
      return;
    }
    const expiry = setTimeout(() => setGuidance({ route, status: 'waiting' }), remainingLifetime);
    const result = stepProgress(
      progressRef.current,
      geometry,
      { lat, lon, accuracyM: accuracy, speedMps: speed != null && speed >= 0 ? speed : null, timeMs: timestamp },
      offRouteParams(costing, config.navigation),
    );
    progressRef.current = result.state;
    progressRoute.current = route;
    setProgress(result.state);
    const status = result.onRoute
      ? (result.state.everOnRoute && result.state.offSinceMs === null ? 'ready' : 'waiting')
      : 'offRoute';
    setGuidance({ route, status });

    const prev = prevFixRef.current;
    const heading = prev ? bearingBetween(prev, { lat, lon }) : null;
    prevFixRef.current = { lat, lon };

    if (result.needsReroute && config.features.rerouting && destination) {
      const r = rerouteRef.current;
      const backoff = 2 ** Math.min(r.failures, 3);
      if (!pendingReroute.current && Date.now() - r.lastAt >= config.navigation.rerouteMinIntervalS * 1000 * backoff) {
        const controller = new AbortController();
        pendingReroute.current = controller;
        r.lastAt = Date.now();
        setRerouting(true);
        fetchRoute({ lat, lon }, destination, costing, {
          signal: controller.signal,
          preferPaved,
          language: lang === 'es' ? 'es-ES' : 'en-US',
          ...(heading != null ? { heading } : {}),
        })
          .then(next => {
            if (controller.signal.aborted) return;
            r.failures = 0;
            setRoute(next);
            setRerouteCount(n => n + 1);
          })
          .catch(e => {
            if (controller.signal.aborted) return;
            r.failures += 1; // e.g. off the road network ("no path"): back off, keep the old route
            logError('nav:reroute', e);
          })
          .finally(() => {
            if (pendingReroute.current !== controller) return;
            pendingReroute.current = null;
            setRerouting(false);
          });
      }
    }
    return () => clearTimeout(expiry);
    // The position fix is what drives this; the rest are read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, geometry, lat, lon, timestamp, accuracy]);

  const metrics = useMemo(
    () =>
      geometry && route
        ? tripMetrics(geometry, route.maneuvers, progress.alongM, config.navigation.maneuverAdvanceM)
        : null,
    [geometry, route, progress.alongM, config.navigation.maneuverAdvanceM],
  );

  const guidanceStatus = active && guidance?.route === route && lat != null && lon != null &&
    locationFixLifetimeMs(timestamp, accuracy) > 0 ? guidance.status : 'waiting';
  const onRoute = guidanceStatus === 'ready';
  const upcoming: UpcomingManeuver | null =
    active && route && onRoute && metrics && metrics.upcomingIndex !== null && metrics.distanceToUpcomingM !== null
      ? {
          index: metrics.upcomingIndex,
          maneuver: route.maneuvers[metrics.upcomingIndex],
          distanceToManeuverKm: metrics.distanceToUpcomingM / 1000,
        }
      : null;

  // Arrived = close to the end of the route (never before the first on-route fix).
  const arrivalM = offRouteParams(costing, config.navigation).arrivalM;
  const arrived = active && !!route && (arrivedRoute === route || (
    onRoute && !!metrics && progress.everOnRoute && metrics.remainingDistanceM <= arrivalM
  ));
  useEffect(() => {
    if (arrived) setArrivedRoute(route);
  }, [arrived, route]);

  // Posted speed limit for the current stretch — one Valhalla lookup per route, then local lookups.
  const [speedSegments, setSpeedSegments] = useState<SpeedSegment[]>([]);
  useEffect(() => {
    if (!active || !route || !config.features.speedLimit) {
      setSpeedSegments([]);
      return;
    }
    let cancelled = false;
    fetchSpeedLimits(route.encodedShape).then(segs => {
      if (!cancelled) setSpeedSegments(segs);
    });
    return () => {
      cancelled = true;
    };
  }, [active, route, config.features.speedLimit]);
  const speedLimitMph =
    active && geometry && onRoute && speedSegments.length > 0
      ? limitAtShapeIndex(speedSegments, shapeIndexAtAlong(geometry, progress.alongM))
      : null;

  // --- Battery (see navPowerPolicy.ts): adaptive GPS rate and a post-arrival shutdown ---
  const stationarySinceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!active) {
      stationarySinceRef.current = null;
      return;
    }
    const now = Date.now();
    stationarySinceRef.current = nextStationarySince(stationarySinceRef.current, speed != null && speed >= 0 ? speed : null, now);
    setNavLocationInterval(desiredIntervalMs(costing, stationarySinceRef.current, now));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, speed, timestamp, costing]);
  useEffect(() => {
    if (!active || !arrived) return;
    const timer = setTimeout(stopNavNotificationAfterArrival, ARRIVAL_GRACE_MS);
    return () => clearTimeout(timer);
  }, [active, arrived]);

  const voice = useVoiceGuidance({ active, arrived, route, upcoming, costing, lang, config, rerouteCount });

  // The live speedometer — mph because that is what Belize's road signs use (see
  // gpsSpeedToMph); a negative reading means "unavailable", not "reverse".
  const speedMph = guidanceStatus === 'waiting' ? null : gpsSpeedToMph(speed);

  // Spoken over-the-limit warning (see voice/speedWarning.ts); off via the console's voice.speedWarnings.
  const speedWarnRef = useRef<SpeedWarnState>(INITIAL_SPEED_WARN);
  useEffect(() => {
    if (!active || !config.voice.speedWarnings) {
      speedWarnRef.current = INITIAL_SPEED_WARN;
      return;
    }
    const r = stepSpeedWarning(speedWarnRef.current, speedMph, speedLimitMph, Date.now());
    speedWarnRef.current = r.state;
    if (r.warn && speedLimitMph !== null) {
      voice.announce('speed-warning', translate('Speed limit {mph}. Please slow down.', { mph: speedLimitMph }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, speedMph, speedLimitMph, config.voice.speedWarnings]);

  // Trip summary on arrival: when the trip began, and when we first counted as arrived.
  const startedAtRef = useRef(0);
  const arrivedAtRef = useRef<number | null>(null);
  useEffect(() => {
    arrivedAtRef.current = arrived ? arrivedAtRef.current ?? Date.now() : null;
  }, [arrived]);
  const summary = arrived && arrivedAtRef.current ? tripSummary(progress.alongM, startedAtRef.current, arrivedAtRef.current) : null;

  const start = () => {
    startedAtRef.current = Date.now();
    if (!locationEnabled) setLocationEnabled(true);
    prevFixRef.current = null;
    cancelReroute();
    rerouteRef.current = { lastAt: 0, failures: 0 };
    setRerouteCount(0);
    setActive(true);
    cameraRef.current?.zoomTo(17, { duration: reduceMotion ? 0 : 300 });
  };

  const cancelReroute = () => {
    pendingReroute.current?.abort();
    pendingReroute.current = null;
    setRerouting(false);
  };
  const end = () => {
    cancelReroute();
    setActive(false);
  };

  const remainingTrip = onRoute && metrics
    ? { distanceKm: metrics.remainingDistanceM / 1000, durationMin: metrics.remainingDurationSec / 60 }
    : null;
  const arrivalTime = remainingTrip ? new Date(Date.now() + remainingTrip.durationMin * 60000) : null;

  const displayProgress = active && geometry && progress.everOnRoute && progressRoute.current === route
    ? { geometry, alongM: arrived ? geometry.totalM : progress.alongM }
    : null;
  return { active, guidanceStatus, displayProgress, start, end, upcoming, arrived, summary, remainingTrip, arrivalTime, speedMph, speedLimitMph, rerouting, rerouteCount, voice };
}
