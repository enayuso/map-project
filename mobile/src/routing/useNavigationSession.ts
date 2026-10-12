/**
 * Live turn-by-turn navigation session, extracted from App.tsx (which had grown to
 * ~2,000 lines): owns the "navigating" flag, which maneuver is next, arrival, the
 * posted speed limit, the speedometer and spoken guidance, and hands back plain values.
 * Behaviour is unchanged from when this lived inline — see navigation.ts for what the
 * current (straight-line, no map-matching) model does and doesn't do.
 */
import { useEffect, useState, type RefObject } from 'react';
import type { CameraRef, useCurrentPosition } from '@maplibre/maplibre-react-native';
import type { Costing, RouteResult } from './api';
import { getRemainingTrip, getUpcomingManeuver, gpsSpeedToMph, type UpcomingManeuver } from './navigation';
import { fetchSpeedLimits, limitAtShapeIndex, nearestShapeIndex, type SpeedSegment } from './speedLimits';
import type { RemoteConfig } from '../remoteConfig/types';
import { useVoiceGuidance } from '../voice/useVoiceGuidance';

type Args = {
  route: RouteResult | null;
  currentPosition: ReturnType<typeof useCurrentPosition>;
  costing: Costing;
  lang: 'en' | 'es';
  config: RemoteConfig;
  locationEnabled: boolean;
  setLocationEnabled: (on: boolean) => void;
  cameraRef: RefObject<CameraRef | null>;
};

export type NavigationSession = {
  active: boolean;
  start: () => void;
  end: () => void;
  upcoming: UpcomingManeuver | null;
  arrived: boolean;
  remainingTrip: { distanceKm: number; durationMin: number } | null;
  speedMph: number | null;
  speedLimitMph: number | null;
  voice: ReturnType<typeof useVoiceGuidance>;
};

export function useNavigationSession({
  route,
  currentPosition,
  costing,
  lang,
  config,
  locationEnabled,
  setLocationEnabled,
  cameraRef,
}: Args): NavigationSession {
  const [active, setActive] = useState(false);
  const [currentManeuverIndex, setCurrentManeuverIndex] = useState(0);

  const upcoming =
    active && route && currentPosition
      ? getUpcomingManeuver(route, currentManeuverIndex, {
          lat: currentPosition.coords.latitude,
          lon: currentPosition.coords.longitude,
        })
      : null;
  // Arrived only once we actually have a position to compare — before the first GPS fix
  // `upcoming` is null too, which must not read as "trip complete".
  const arrived = active && !!currentPosition && !!route && !upcoming;

  // Posted speed limit for the current stretch — one Valhalla lookup per route when
  // navigation starts, then local math per GPS fix (see speedLimits.ts).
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
    active && route && currentPosition && upcoming && speedSegments.length > 0
      ? limitAtShapeIndex(
          speedSegments,
          nearestShapeIndex(
            route.geometry.coordinates as [number, number][],
            { lat: currentPosition.coords.latitude, lon: currentPosition.coords.longitude },
            route.maneuvers[upcoming.index - 1]?.beginShapeIndex ?? 0,
            upcoming.maneuver.beginShapeIndex,
          ),
        )
      : null;

  const voice = useVoiceGuidance({ active, arrived, route, upcoming, costing, lang, config });

  // The live speedometer — mph because that is what Belize's road signs use (see
  // gpsSpeedToMph); a negative reading means "unavailable", not "reverse".
  const speedMph = active ? gpsSpeedToMph(currentPosition?.coords.speed) : null;

  useEffect(() => {
    if (!upcoming) return;
    if (upcoming.distanceToManeuverKm <= config.navigation.maneuverAdvanceM / 1000) {
      setCurrentManeuverIndex(upcoming.index);
    }
  }, [upcoming, config.navigation.maneuverAdvanceM]);

  const start = () => {
    if (!locationEnabled) setLocationEnabled(true);
    setCurrentManeuverIndex(0);
    setActive(true);
    cameraRef.current?.zoomTo(17, { duration: 500 });
  };

  const end = () => setActive(false);

  const remainingTrip = route ? getRemainingTrip(route, currentManeuverIndex) : null;

  return { active, start, end, upcoming, arrived, remainingTrip, speedMph, speedLimitMph, voice };
}
