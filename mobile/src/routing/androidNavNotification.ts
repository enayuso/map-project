/**
 * JS side of background location, for turn-by-turn navigation and live location sharing.
 *  - Android: the foreground service + ongoing notification (android/.../NavigationService.kt) keeps
 *    location and voice alive in the background; for navigation it shows the next turn and ETA, for
 *    sharing a "Sharing your location" notification with a Stop button.
 *  - iOS: a background-location session (ios/BelizeMap/BackgroundLocationModule.swift); iOS shows its
 *    own blue location indicator, and the Live Activity (liveActivity.ts) covers the trip card.
 * Both deliver fixes as "NavLocation" events, which keep arriving with the app in the background
 * (MapLibre's own location hook pauses there). Navigation state is a one-way mirror — never read back.
 */
import { DeviceEventEmitter, NativeEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { useEffect, useState } from 'react';

const { NavigationNotificationModule, BackgroundLocationModule } = NativeModules;

let iosEmitter: NativeEventEmitter | null = null;
function locationEvents(): { addListener: (name: string, cb: (e: any) => void) => { remove: () => void } } | null {
  if (Platform.OS === 'android') return NavigationNotificationModule ? DeviceEventEmitter : null;
  if (Platform.OS === 'ios' && BackgroundLocationModule) {
    iosEmitter ??= new NativeEventEmitter(BackgroundLocationModule);
    return iosEmitter;
  }
  return null;
}

let running = false;
let pendingNavigation: { title: string; text: string } | null = null;
let notificationPermission: Promise<void> | null = null;
// After the post-arrival grace period the service is stopped on purpose; don't restart it for the
// same trip when a later state change calls syncNavNotification again.
let suppressed = false;
let lastIntervalMs = 0;
let lastKey = '';
let lastAt = 0;
const MIN_UPDATE_INTERVAL_MS = 2000;

async function ensureNotificationPermission(): Promise<void> {
  // Android 13+ needs a runtime grant to *show* the notification. The service still runs
  // without it (so guidance keeps working); the notification just stays hidden.
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    if (!notificationPermission) {
      notificationPermission = Promise.resolve()
        .then(() => PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS'))
        .then(() => {}, () => {})
        .finally(() => { notificationPermission = null; });
    }
    await notificationPermission;
  }
}

export async function syncNavNotification(title: string, text: string): Promise<void> {
  if (Platform.OS === 'ios') {
    if (!running && !suppressed && BackgroundLocationModule) {
      running = true;
      BackgroundLocationModule.start('navigation');
    }
    return;
  }
  if (Platform.OS !== 'android' || !NavigationNotificationModule || suppressed) return;
  if (pendingNavigation) {
    pendingNavigation.title = title;
    pendingNavigation.text = text;
    return;
  }
  try {
    if (!running) {
      const pending = { title, text };
      pendingNavigation = pending;
      await ensureNotificationPermission();
      if (pendingNavigation !== pending) return;
      pendingNavigation = null;
      NavigationNotificationModule.start(pending.title, pending.text);
      running = true;
      lastKey = `${pending.title}|${pending.text}`;
      lastAt = Date.now();
      return;
    }
    const key = `${title}|${text}`;
    const now = Date.now();
    if (key === lastKey || now - lastAt < MIN_UPDATE_INTERVAL_MS) return;
    NavigationNotificationModule.update(title, text);
    lastKey = key;
    lastAt = now;
  } catch {
    // best-effort polish layered on navigation that works without it
  }
}

/** GPS fix interval for the native listener (see navPowerPolicy.ts); no-op until the service runs. */
export function setNavLocationInterval(ms: number): void {
  if (Platform.OS !== 'android' || !NavigationNotificationModule || !running || ms === lastIntervalMs) return;
  lastIntervalMs = ms;
  try {
    NavigationNotificationModule.setInterval(ms);
  } catch {
    // power tuning is best-effort
  }
}

/** Stops the service and GPS some time after arrival even though the trip screen is still open. */
export function stopNavNotificationAfterArrival(): void {
  endNavNotification();
  suppressed = true;
}

export function endNavNotification(): void {
  suppressed = false; // a new trip may start the service again
  pendingNavigation = null;
  lastIntervalMs = 0;
  if (Platform.OS === 'ios') {
    if (running && BackgroundLocationModule) BackgroundLocationModule.stop('navigation');
    running = false;
    return;
  }
  if (Platform.OS !== 'android' || !NavigationNotificationModule || !running) return;
  running = false;
  lastKey = '';
  try {
    NavigationNotificationModule.stop();
  } catch {
    // nothing to recover
  }
}

/** Keeps the screen on while navigating (both platforms); pass false to release. */
export function setKeepScreenOn(on: boolean): void {
  try {
    if (Platform.OS === 'android') NavigationNotificationModule?.setKeepAwake(on);
    else if (Platform.OS === 'ios') BackgroundLocationModule?.setKeepAwake(on);
  } catch {
    // cosmetic convenience; never fail navigation over it
  }
}

// ---- Live location sharing ---------------------------------------------------------------

export async function requirePreciseLocation(prompt = true): Promise<boolean> {
  if (Platform.OS === 'ios' && BackgroundLocationModule?.authorizePreciseLocation) {
    return BackgroundLocationModule.authorizePreciseLocation(prompt);
  }
  if (Platform.OS !== 'android') return true;
  const { ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION } = PermissionsAndroid.PERMISSIONS;
  if (await PermissionsAndroid.check(ACCESS_FINE_LOCATION)) return true;
  if (!prompt) return false;
  const result = await PermissionsAndroid.requestMultiple([ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION]);
  return result[ACCESS_FINE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED;
}

let sharingRun: object | null = null;

/** Keeps location (and the app process) alive while a share is active, with the app in the background. */
export async function startSharingKeepAlive(title: string, text: string, shareUrl: string, ownerToken: string, stopLabel: string): Promise<void> {
  if (sharingRun) return;
  const run = {};
  sharingRun = run;
  if (Platform.OS === 'android' && NavigationNotificationModule) {
    try {
      if (!await requirePreciseLocation(false)) {
        if (sharingRun === run) sharingRun = null;
        return;
      }
      await ensureNotificationPermission();
      if (sharingRun !== run) return;
      NavigationNotificationModule.startSharing(title, text, shareUrl, ownerToken, stopLabel);
    } catch {
      if (sharingRun === run) sharingRun = null;
    }
  } else if (Platform.OS === 'ios' && BackgroundLocationModule) {
    BackgroundLocationModule.startSharing(shareUrl, ownerToken);
  }
}

export function stopSharingKeepAlive(): void {
  if (!sharingRun) return;
  sharingRun = null;
  try {
    if (Platform.OS === 'android') NavigationNotificationModule?.stopSharing();
    else if (Platform.OS === 'ios') BackgroundLocationModule?.stopSharing();
  } catch {
    // nothing to recover
  }
}

/**
 * True where native code uploads the share's position itself (Android service, iOS location module): JS timers can pause in
 * the background, so useSharing must not also push from JS (it would double the request rate).
 */
export const sharingPushesNatively =
  (Platform.OS === 'android' && !!NavigationNotificationModule) || (Platform.OS === 'ios' && !!BackgroundLocationModule);

/** Android: the user tapped "Stop sharing" in the notification, or the server ended the share. */
export function onSharingStopRequested(cb: () => void): () => void {
  const events = locationEvents();
  if (!events) return () => {};
  const sub = events.addListener('SharingStopRequested', () => {
    sharingRun = null;
    cb();
  });
  return () => sub.remove();
}

export type NavLocation = { lat: number; lon: number; accuracyM: number | null; speedMps: number | null; bearing: number | null; timeMs: number };

/**
 * Fixes from the native background-location listener (null if unsupported or before the first fix). It keeps delivering with the app in the background, unlike
 * MapLibre's own hook, which pauses with the activity — see NavigationNotificationModule.kt.
 */
export function useNavLocation(active: boolean): NavLocation | null {
  const [fix, setFix] = useState<NavLocation | null>(null);
  useEffect(() => {
    const events = locationEvents();
    if (!events || !active) {
      setFix(null);
      return;
    }
    const sub = events.addListener('NavLocation', (e: any) =>
      setFix({
        lat: e.lat,
        lon: e.lon,
        accuracyM: e.accuracy >= 0 ? e.accuracy : null,
        speedMps: e.speed >= 0 ? e.speed : null,
        bearing: e.bearing >= 0 ? e.bearing : null,
        timeMs: e.time,
      }),
    );
    return () => sub.remove();
  }, [active]);
  return fix;
}
