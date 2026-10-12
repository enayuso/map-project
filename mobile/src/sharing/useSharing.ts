/**
 * State + handlers for live location sharing (see sharing/README.md for the
 * short-code, no-accounts access model). Two independent halves: sharing my
 * own position (push, on an interval) and viewing someone else's (poll, on a
 * separate interval) — a device can do either, both, or neither. Extracted
 * out of App.tsx — see src/errors/useErrorLog.ts's header comment for why.
 * `locationEnabled`/`setLocationEnabled`/`currentPosition` are parameters
 * (not owned here) since GPS is core, cross-feature state — this hook only
 * reads it (to push updates) and can turn it on (starting a share implies
 * needing a fix), not own its lifecycle.
 */
import { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { useCurrentPosition } from '@maplibre/maplibre-react-native';
import { createShare, getSharedPosition, SharingHttpError, stopShare, updateShare, type SharedPosition } from './api';
import { SHARING_URL } from '../config';
import { logError } from '../errors/logger';
import { onSharingStopRequested, sharingPushesNatively, startSharingKeepAlive, stopSharingKeepAlive, useNavLocation } from '../routing/androidNavNotification';
import { translate } from '../i18n/translate';

const ACTIVE_SHARE_KEY = 'belizemap:active-share';

type CurrentPosition = ReturnType<typeof useCurrentPosition>;

export type UseSharing = {
  panelVisible: boolean;
  toggle: () => void;
  close: () => void;
  myCode: string | null;
  busy: boolean;
  error: string | null;
  startSharing: () => Promise<void>;
  stopSharing: () => void;
  viewedPosition: SharedPosition | null;
  viewingBusy: boolean;
  viewingError: string | null;
  startViewing: (rawCode: string) => Promise<void>;
  stopViewing: () => void;
};

export function useSharing(
  locationEnabled: boolean,
  setLocationEnabled: (enabled: boolean) => void,
  currentPosition: CurrentPosition,
  closeUtilityPanels: () => void,
): UseSharing {
  const [panelVisible, setPanelVisible] = useState(false);
  const [myCode, setMyCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewingCode, setViewingCode] = useState<string | null>(null);
  const [viewedPosition, setViewedPosition] = useState<SharedPosition | null>(null);
  const [viewingBusy, setViewingBusy] = useState(false);
  const [viewingError, setViewingError] = useState<string | null>(null);

  // Remember an active share across app restarts: the share lives on the server for hours, so after
  // a relaunch (or the OS reclaiming the app) the user keeps their code and updates resume — but only
  // if the server still knows the share (it may have expired or been stopped elsewhere).
  const restoredRef = useRef(false);
  useEffect(() => {
    AsyncStorage.getItem(ACTIVE_SHARE_KEY)
      .then(async code => {
        if (!code) return;
        try {
          await getSharedPosition(code);
          setMyCode(code);
        } catch {
          AsyncStorage.removeItem(ACTIVE_SHARE_KEY).catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => {
        restoredRef.current = true;
      });
  }, []);
  useEffect(() => {
    // Until the stored share has been checked, the initial null must not erase it.
    if (!restoredRef.current && !myCode) return;
    if (myCode) AsyncStorage.setItem(ACTIVE_SHARE_KEY, myCode).catch(() => {});
    else AsyncStorage.removeItem(ACTIVE_SHARE_KEY).catch(() => {});
  }, [myCode]);

  // A ref, not a direct effect dependency — currentPosition updates far more
  // often than the 15s push interval below should actually fire, and
  // depending on it directly would reset the interval's own timer on every
  // GPS tick, which could starve it from ever firing at all if fixes arrive
  // faster than 15s apart. The interval reads the *latest* position each
  // time it ticks; only myCode itself (start/stop) should recreate it.
  const currentPositionRef = useRef(currentPosition);
  useEffect(() => {
    currentPositionRef.current = currentPosition;
  }, [currentPosition]);

  // While a share is active, the OS-level background location session (Android foreground service /
  // iOS background location) feeds fixes that keep arriving with the app in the background — MapLibre's
  // own position pauses there. The push below uses whichever fix is newer. This is how Kakao Map and
  // Naver Map keep sharing alive too: a visible "sharing your location" indicator, not silent tracking.
  const bgFix = useNavLocation(!!myCode);
  const bgFixRef = useRef(bgFix);
  useEffect(() => {
    bgFixRef.current = bgFix;
  }, [bgFix]);

  useEffect(() => {
    if (!myCode) return;
    startSharingKeepAlive(translate('Sharing your location'), translate('Tap to open BelizeMap'), `${SHARING_URL}/shares/${myCode}`, translate('Stop sharing'));
    const offStop = onSharingStopRequested(() => {
      stopShare(myCode).catch(() => {});
      setMyCode(null);
    });
    return () => {
      offStop();
      stopSharingKeepAlive();
    };
  }, [myCode]);

  useEffect(() => {
    // Where native code uploads the position itself (Android service, iOS location module; JS timers
    // can pause in the background) this JS push stays off; it remains only as a fallback.
    if (!myCode || sharingPushesNatively) return;
    const interval = setInterval(() => {
      const pos = currentPositionRef.current;
      const bg = bgFixRef.current;
      // Newest of the two sources (MapLibre's foreground position vs. the background session's).
      const useBg = bg && (!pos || bg.timeMs > pos.timestamp);
      const lat = useBg ? bg.lat : pos?.coords.latitude;
      const lon = useBg ? bg.lon : pos?.coords.longitude;
      if (lat === undefined || lon === undefined) return;
      updateShare(myCode, lat, lon).catch(e => {
        // A 429 means this device's shared rate-limit budget (see
        // useMeetup.ts's LIVE_SHARE_POLL_MS comment — this push interval
        // hits the identical per-IP-limited endpoint) was hit this tick,
        // not that the share actually ended — found in review, after the
        // sibling live-share poller had already been fixed to make this
        // same distinction and this one hadn't. Skip and retry next tick.
        if (e instanceof SharingHttpError && e.status === 429) return;
        // The share expired/was removed server-side unexpectedly — stop
        // pretending to still be sharing rather than retry forever.
        setMyCode(null);
      });
    }, 15000);
    return () => clearInterval(interval);
  }, [myCode]);

  useEffect(() => {
    if (!viewingCode) return;
    const poll = () => {
      getSharedPosition(viewingCode)
        .then(pos => {
          setViewedPosition(pos);
          setViewingError(null);
        })
        .catch(e => {
          // Same reasoning as the push interval above: a 429 is this
          // device's own shared rate-limit budget, not the share being
          // gone — leave the last-known position and any existing error
          // alone and just retry next tick, rather than blanking a good
          // position and surfacing a raw "Sharing service 429" string.
          if (e instanceof SharingHttpError && e.status === 429) return;
          setViewedPosition(null);
          setViewingError(e.message);
        });
    };
    poll(); // fetch immediately, don't make the viewer wait out the first interval
    const interval = setInterval(poll, 10000);
    return () => clearInterval(interval);
  }, [viewingCode]);

  const toggle = () => {
    if (panelVisible) {
      setPanelVisible(false);
    } else {
      closeUtilityPanels();
      setPanelVisible(true);
    }
  };

  // Starting a share needs a first fix. If there is none yet (location was off), turn it on and
  // start automatically as soon as one arrives, instead of making the user tap twice.
  const [pendingStart, setPendingStart] = useState(false);

  const beginShare = async (lat: number, lon: number) => {
    setBusy(true);
    setError(null);
    try {
      const { code } = await createShare(lat, lon);
      setMyCode(code);
    } catch (e) {
      logError('sharing:start', e);
      setError(translate('Could not start sharing — try again.'));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!pendingStart) return;
    if (currentPosition) {
      setPendingStart(false);
      beginShare(currentPosition.coords.latitude, currentPosition.coords.longitude);
      return;
    }
    const timeout = setTimeout(() => {
      setPendingStart(false);
      setError(translate('Waiting for a GPS fix — try again in a moment.'));
    }, 20000);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingStart, currentPosition]);

  const startSharing = async () => {
    if (!locationEnabled) setLocationEnabled(true);
    if (!currentPosition) {
      setError(null);
      setPendingStart(true);
      return;
    }
    await beginShare(currentPosition.coords.latitude, currentPosition.coords.longitude);
  };

  const stopSharing = () => {
    if (myCode) stopShare(myCode).catch(() => {}); // best-effort — it'll expire on its own regardless
    setMyCode(null);
  };

  const startViewing = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    setViewingBusy(true);
    setViewingError(null);
    try {
      const pos = await getSharedPosition(code);
      setViewedPosition(pos);
      setViewingCode(code);
    } catch (e) {
      logError('sharing:view', e);
      setViewingError(e instanceof Error ? e.message : 'Could not find that share.');
    } finally {
      setViewingBusy(false);
    }
  };

  const stopViewing = () => {
    setViewingCode(null);
    setViewedPosition(null);
    setViewingError(null);
  };

  return {
    panelVisible,
    toggle,
    close: () => setPanelVisible(false),
    myCode,
    busy: busy || pendingStart,
    error,
    startSharing,
    stopSharing,
    viewedPosition,
    viewingBusy,
    viewingError,
    startViewing,
    stopViewing,
  };
}
