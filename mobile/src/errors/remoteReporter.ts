/**
 * Optional anonymous error reporting to our own backend (POST /client-errors).
 * Off unless the console's `errorReporting` switch is on (App.tsx forwards
 * it here). Deliberately minimal and defensive:
 *   - sends only scope, message, a short stack, app version, platform and
 *     language — never logError()'s `extra` context (which can hold place
 *     names, coordinates or search text), never any identifier;
 *   - never throws and never reports its own failures (no feedback loops);
 *   - de-duplicates identical reports for a minute and stops after a fixed
 *     budget per app session, so one bad loop can't flood the server or the
 *     user's data.
 * Network-failure errors are skipped: an offline phone can't deliver them
 * anyway and they say nothing about a defect.
 */
import { Platform } from 'react-native';
import { APP_VERSION, SHARING_URL } from '../config';
import { getActiveLanguage } from '../i18n/translate';

const MAX_REPORTS_PER_SESSION = 20;
const DEDUPE_WINDOW_MS = 60_000;

let enabled = false;
let sent = 0;
const recent = new Map<string, number>();

export function setErrorReportingEnabled(on: boolean): void {
  enabled = on;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

export function reportError(scope: string, message: string, stack?: string, now = Date.now()): void {
  if (!enabled || sent >= MAX_REPORTS_PER_SESSION) return;
  if (/network request failed|failed to fetch|timeout|aborted/i.test(message)) return;
  const key = `${scope}|${message}`;
  const last = recent.get(key);
  if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return;
  recent.set(key, now);
  sent += 1;
  try {
    fetch(`${SHARING_URL}/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: clip(scope, 60),
        message: clip(message, 300),
        stack: stack ? clip(stack, 1500) : undefined,
        appVersion: APP_VERSION,
        platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : undefined,
        language: getActiveLanguage(),
      }),
    }).catch(() => {});
  } catch {
    // never let reporting itself fail visibly
  }
}

/** Test-only. */
export function resetReporterForTests(): void {
  enabled = false;
  sent = 0;
  recent.clear();
}
