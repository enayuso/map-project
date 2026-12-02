/**
 * JS side of the Live Activity/Dynamic Island integration — per docs/
 * research/10-remaining-feature-gaps.md, the single most "Kakao/Naver
 * literally cannot do this" feature available, since Live Activities are
 * iOS-only. Talks to ios/BelizeMap/LiveActivityModule.swift, which starts/
 * updates/ends an ActivityKit activity mirroring whatever this app's own
 * live-navigation state (App.tsx's route/currentManeuverIndex) already is
 * — this module never reads navigation state back, it's a pure one-way
 * mirror driven by the existing turn-by-turn logic in navigation.ts.
 *
 * A no-op (never throws) wherever the native module isn't present — older
 * iOS, or a non-iOS/test environment — since this is pure polish layered
 * on top of turn-by-turn navigation that works perfectly well without it.
 */

import { NativeModules, Platform } from 'react-native';

const { LiveActivityModule } = NativeModules;

export type LiveActivityUpdate = {
  nextInstruction: string;
  distanceToManeuverKm: number;
  etaMinutes: number;
  maneuverSymbol: string;
  arrivalLabel?: string;
};

let activityRunning = false;
let activityWork = Promise.resolve();

function queueActivityWork(work: () => Promise<void>): Promise<void> {
  // GPS and render updates can arrive while ActivityKit is still starting.
  // Keep starts, updates and ends in order across that native call.
  activityWork = activityWork.then(work).catch(() => {
    // Live Activity failures should leave turn-by-turn guidance available.
  });
  return activityWork;
}

/**
 * Starts the activity on first call, updates it on every call after —
 * App.tsx just calls this on every navigation-state change and doesn't
 * need to track "have I started yet" itself.
 */
export async function syncLiveActivity(
  costingLabel: string,
  update: LiveActivityUpdate,
): Promise<void> {
  if (Platform.OS !== 'ios' || !LiveActivityModule) return;
  return queueActivityWork(async () => {
    if (!activityRunning) {
      const started: boolean = await LiveActivityModule.startActivity({ costingLabel, ...update });
      activityRunning = started;
    } else {
      await LiveActivityModule.updateActivity(update);
    }
  });
}

export async function endLiveActivity(): Promise<void> {
  if (Platform.OS !== 'ios' || !LiveActivityModule) return;
  return queueActivityWork(async () => {
    // ActivityKit can still hold activities after the app process exits.
    activityRunning = false;
    await LiveActivityModule.endActivity();
  });
}
