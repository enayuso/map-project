/**
 * Live Activity / Dynamic Island integration (iOS only) — per
 * docs/research/10-remaining-feature-gaps.md, the single most
 * "Kakao/Naver literally cannot do this" feature available, since Live
 * Activities are iOS-only. See liveActivity.ts's own header comment: this
 * is a pure one-way mirror of App.tsx's existing live-navigation state,
 * never read back. Extracted out of App.tsx — see
 * src/errors/useErrorLog.ts's header comment for why. Owns no state of
 * its own, same as useSpotlight — every dependency is a parameter, since
 * the whole feature is "reflect this core navigation state outward,"
 * nothing this hook itself needs to track.
 */
import { useEffect } from 'react';
import { syncLiveActivity, endLiveActivity } from './liveActivity';
import { syncNavNotification, endNavNotification } from './androidNavNotification';
import { translate } from '../i18n/translate';
import { COSTING_LABELS } from './RoutePanel';
import { maneuverIcon, type UpcomingManeuver } from './navigation';
import type { Costing } from './api';

type RemainingTrip = { distanceKm: number; durationMin: number };

export function useLiveActivity(
  navigationActive: boolean,
  navigationArrived: boolean,
  upcomingManeuver: UpcomingManeuver | null,
  remainingTrip: RemainingTrip | null,
  costing: Costing,
  arrivalTime: Date | null = null,
): void {
  // A Date is a new object every render; key the effect on the minute it points at instead.
  const arrivalMinute = arrivalTime ? Math.floor(arrivalTime.getTime() / 60000) : null;

  useEffect(() => {
    if (!navigationActive) return;
    // Android: ongoing notification + foreground service (no-op on iOS).
    if (navigationArrived) {
      syncNavNotification(translate("You've arrived"), translate('Trip complete'));
    } else if (upcomingManeuver && remainingTrip) {
      const dist = upcomingManeuver.distanceToManeuverKm;
      const distLabel = dist < 1 ? `${Math.round((dist * 1000) / 10) * 10} m` : `${dist.toFixed(1)} km`;
      const summary = translate('{min} min · {km} km remaining', {
        min: Math.round(remainingTrip.durationMin),
        km: remainingTrip.distanceKm.toFixed(1),
      });
      const arrive = arrivalTime
        ? ` · ${translate('Arrive {time}', { time: arrivalTime.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) })}`
        : '';
      syncNavNotification(`${maneuverIcon(upcomingManeuver.maneuver.type)} ${upcomingManeuver.maneuver.instruction}`, `${distLabel} · ${summary}${arrive}`);
    }
    if (navigationArrived) {
      syncLiveActivity(COSTING_LABELS[costing], {
        nextInstruction: "You've arrived",
        distanceToManeuverKm: 0,
        etaMinutes: 0,
        maneuverEmoji: '🏁',
      });
      return;
    }
    if (!upcomingManeuver || !remainingTrip) return;
    syncLiveActivity(COSTING_LABELS[costing], {
      nextInstruction: upcomingManeuver.maneuver.instruction,
      distanceToManeuverKm: upcomingManeuver.distanceToManeuverKm,
      etaMinutes: Math.round(remainingTrip.durationMin),
      maneuverEmoji: maneuverIcon(upcomingManeuver.maneuver.type),
    });
    // arrivalTime is covered by arrivalMinute (a Date is a new object every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigationActive, navigationArrived, upcomingManeuver, remainingTrip, costing, arrivalMinute]);

  useEffect(() => {
    if (!navigationActive) {
      endLiveActivity();
      endNavNotification();
    }
  }, [navigationActive]);
}
