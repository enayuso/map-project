/**
 * JS side of the Android ongoing-navigation notification + foreground service
 * (android/.../NavigationService.kt): keeps location and voice alive when the app
 * is in the background, and shows the next turn and ETA in the shade/lock screen.
 * Android counterpart of the iOS Live Activity (liveActivity.ts); a no-op elsewhere.
 * A pure one-way mirror of navigation state — never read back.
 */
import { DeviceEventEmitter, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { useEffect, useState } from 'react';

const { NavigationNotificationModule } = NativeModules;

let running = false;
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
    try {
      await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS' as any);
    } catch {
      // not worth failing navigation over
    }
  }
}

export async function syncNavNotification(title: string, text: string): Promise<void> {
  if (Platform.OS !== 'android' || !NavigationNotificationModule || suppressed) return;
  const key = `${title}|${text}`;
  const now = Date.now();
  if (running && (key === lastKey || now - lastAt < MIN_UPDATE_INTERVAL_MS)) return;
  lastKey = key;
  lastAt = now;
  try {
    if (!running) {
      running = true;
      await ensureNotificationPermission();
      NavigationNotificationModule.start(title, text);
    } else {
      NavigationNotificationModule.update(title, text);
    }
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
  lastIntervalMs = 0;
  if (Platform.OS !== 'android' || !NavigationNotificationModule || !running) return;
  running = false;
  lastKey = '';
  try {
    NavigationNotificationModule.stop();
  } catch {
    // nothing to recover
  }
}

export type NavLocation = { lat: number; lon: number; accuracyM: number | null; speedMps: number | null; bearing: number | null; timeMs: number };

/**
 * Fixes from the native navigation location listener (Android only; null elsewhere or
 * before the first fix). It keeps delivering with the app in the background, unlike
 * MapLibre's own hook, which pauses with the activity — see NavigationNotificationModule.kt.
 */
export function useNavLocation(active: boolean): NavLocation | null {
  const [fix, setFix] = useState<NavLocation | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'android' || !NavigationNotificationModule || !active) {
      setFix(null);
      return;
    }
    const sub = DeviceEventEmitter.addListener('NavLocation', (e: any) =>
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
