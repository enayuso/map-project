/**
 * Single source of truth for where the dev backend lives.
 *
 * 127.0.0.1 reaches the host Mac from the iOS Simulator, but inside the
 * Android emulator it is the emulator itself — the host is 10.0.2.2. (A
 * physical device on either platform needs a real LAN IP / deployed URL;
 * set BACKEND_HOST below.)
 */
import { Platform } from 'react-native';

export const BACKEND_HOST = Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1';

export const MARTIN_URL = `http://${BACKEND_HOST}:3000`;
export const VALHALLA_URL = `http://${BACKEND_HOST}:8002`;
export const NOMINATIM_URL = `http://${BACKEND_HOST}:8082`;
export const TYPESENSE_URL = `http://${BACKEND_HOST}:8108`;
export const SHARING_URL = `http://${BACKEND_HOST}:8090`;

/**
 * Bundled style JSONs hardcode 127.0.0.1 (they're also served verbatim by
 * Martin). Rewrite the host at load time so one canonical file works on both
 * platforms. A no-op on iOS.
 */
export function withBackendHost<T>(style: T): T {
  if (BACKEND_HOST === '127.0.0.1') return style;
  return JSON.parse(JSON.stringify(style).split('127.0.0.1').join(BACKEND_HOST));
}
