/**
 * Client for sharing/'s location-sharing REST API — see that directory's
 * own README for the full design (short-code access model, sliding
 * expiry). This file is deliberately thin: it's a 1:1 wrapper over four
 * endpoints, no client-side logic beyond that.
 *
 * NOTE: 127.0.0.1 resolves to the host Mac from the iOS Simulator only —
 * same caveat as src/search/api.ts and src/routing/api.ts.
 */

import { withRequestTimeout } from '../network/request';
import { SHARING_URL } from '../config';

const SHARE_REQUEST_TIMEOUT_MS = 8_000;

export type ShareInfo = {
  code: string;
  expiresAt: string;
  ownerToken: string;
};

export type SharedPosition = {
  lat: number;
  lon: number;
  label: string | null;
  updatedAt: string;
  expiresAt: string;
};

/**
 * Thrown for any non-404 non-2xx response, carrying the real HTTP status —
 * found in review: every current caller against this rate-limited service
 * (useMeetup.ts's live-share poll, useSharing.ts's push interval and view
 * poll) needs to tell "the shared-service rate limit was hit this tick" (a
 * 429, worth a quiet retry) apart from "this share is actually gone." A
 * plain `Error('Sharing service 429')` made each caller re-derive that by
 * string-matching a message this file happens to format a certain way — one
 * caller had it, the other two didn't, so the exact bug this class exists
 * to prevent was already live in two-thirds of the pollers hitting this
 * endpoint. A typed status fixes it at the one place that should own it.
 */
export class SharingHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'SharingHttpError';
    this.status = status;
  }
}

/**
 * Exported (not just used locally) so src/lists/api.ts — a different
 * resource on this same backend service, see its own header comment — can
 * share this one implementation instead of maintaining its own copy. Found
 * in review: it did maintain its own copy, which had silently drifted out
 * of sync with this one's SharingHttpError upgrade above.
 */
export async function parseOrThrow<T>(res: Response, notFoundMessage: string): Promise<T> {
  if (res.status === 404) throw new Error(notFoundMessage);
  if (!res.ok) throw new SharingHttpError(res.status, `Sharing service ${res.status}`);
  return res.json();
}

export async function createShare(
  lat: number,
  lon: number,
  label?: string,
): Promise<ShareInfo> {
  return withRequestTimeout(async signal => {
    // The explicit route keeps an older server from accepting the coordinates
    // and replying with a share the app cannot update or revoke.
    const res = await fetch(`${SHARING_URL}/shares/owned`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat, lon, label, access: 'owner-token' }),
      signal,
    });
    const share = await parseOrThrow<ShareInfo>(res, 'Could not start sharing.');
    if (!share.ownerToken) throw new Error('Sharing server did not issue an owner token.');
    return share;
  }, SHARE_REQUEST_TIMEOUT_MS);
}

export async function updateShare(code: string, ownerToken: string, lat: number, lon: number): Promise<void> {
  const res = await withRequestTimeout(signal => fetch(`${SHARING_URL}/shares/${code}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Share-Owner-Token': ownerToken },
    body: JSON.stringify({ lat, lon }),
    signal,
  }), SHARE_REQUEST_TIMEOUT_MS);
  if (!res.ok) throw new SharingHttpError(res.status, 'Could not update the share.');
}

export async function getSharedPosition(code: string, cancel?: AbortSignal): Promise<SharedPosition> {
  return withRequestTimeout(async signal => {
    const res = await fetch(`${SHARING_URL}/shares/${code.trim().toUpperCase()}`, { signal });
    if (res.status === 404) throw new SharingHttpError(404, 'No active share with that code — check it and try again.');
    return parseOrThrow(res, 'No active share with that code — check it and try again.');
  }, SHARE_REQUEST_TIMEOUT_MS, cancel);
}

export async function stopShare(code: string, ownerToken: string): Promise<void> {
  const res = await withRequestTimeout(signal => fetch(`${SHARING_URL}/shares/${code}`, {
    method: 'DELETE',
    headers: { 'X-Share-Owner-Token': ownerToken },
    signal,
  }), SHARE_REQUEST_TIMEOUT_MS);
  if (!res.ok && res.status !== 404) {
    throw new SharingHttpError(res.status, 'Could not stop sharing.');
  }
}
