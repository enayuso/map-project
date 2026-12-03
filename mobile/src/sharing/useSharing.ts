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
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { useCurrentPosition } from '@maplibre/maplibre-react-native';
import { createShare, getSharedPosition, SharingHttpError, stopShare, updateShare, type SharedPosition, type ShareInfo } from './api';
import { SHARING_URL } from '../config';
import { logError } from '../errors/logger';
import { hasUsableLocationAccuracy, locationFixLifetimeMs } from '../map/locationFix';
import { onSharingStopRequested, requirePreciseLocation, sharingPushesNatively, startSharingKeepAlive, stopSharingKeepAlive } from '../routing/androidNavNotification';
import { translate } from '../i18n/translate';

const ACTIVE_SHARE_KEY = 'belizemap:active-share';
const FIRST_FIX_WAIT_MS = 20_000;

type OwnedShare = ShareInfo & { stopping?: boolean };

type CurrentPosition = ReturnType<typeof useCurrentPosition>;

function getPublishableFix(position: CurrentPosition) {
  if (!position || !hasUsableLocationAccuracy(position.coords.accuracy) ||
    locationFixLifetimeMs(position.timestamp, position.coords.accuracy) <= 0) return null;
  return position.coords;
}

function viewingErrorLabel(error: unknown): string {
  if (error instanceof SharingHttpError && error.status === 404) {
    return 'This sharing code is invalid or has expired.';
  }
  if (error instanceof SharingHttpError && error.status === 429) {
    return 'Too many sharing requests. Try again shortly.';
  }
  return 'Could not load the shared location. Check your connection and try again.';
}

export type UseSharing = {
  panelVisible: boolean;
  toggle: () => void;
  close: () => void;
  myCode: string | null;
  stopPending: boolean;
  resumeRequired: boolean;
  resumeSharing: () => void;
  busy: boolean;
  error: string | null;
  startSharing: () => Promise<void>;
  stopSharing: () => void;
  viewedPosition: SharedPosition | null;
  viewingActive: boolean;
  viewingBusy: boolean;
  viewingError: string | null;
  startViewing: (rawCode: string, onOpened?: () => void) => Promise<void>;
  stopViewing: () => void;
};

export function useSharing(
  locationEnabled: boolean,
  setLocationEnabled: (enabled: boolean) => void,
  currentPosition: CurrentPosition,
  closeUtilityPanels: () => void,
): UseSharing {
  const [panelVisible, setPanelVisible] = useState(false);
  const [share, setShare] = useState<OwnedShare | null>(null);
  const shareRef = useRef<OwnedShare | null>(null);
  const [resumeRequired, setResumeRequired] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [permissionPaused, setPermissionPaused] = useState(false);
  const revoking = useRef(false);
  const starting = useRef(false);
  const activeShare = share?.stopping ? null : share;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [watchedShare, setWatchedShare] = useState<{ code: string; controller: AbortController } | null>(null);
  const viewingSession = useRef<AbortController | null>(null);
  const [viewedPosition, setViewedPosition] = useState<SharedPosition | null>(null);
  const [viewingBusy, setViewingBusy] = useState(false);
  const [viewingError, setViewingError] = useState<string | null>(null);

  const applyShare = useCallback((value: OwnedShare | null) => {
    shareRef.current = value;
    setShare(value);
  }, []);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(ACTIVE_SHARE_KEY).then(raw => {
      if (!mounted || !raw) return;
      const stored: OwnedShare = JSON.parse(raw);
      if (typeof stored?.code === 'string' && typeof stored.ownerToken === 'string') {
        // A process can close after Stop but before storage or the network
        // acknowledges it. Require an explicit resume after a cold launch.
        setResumeRequired(!stored.stopping);
        applyShare(stored);
      }
    }).catch(() => {
      if (mounted) setError(translate('Start a new share to use live location with this version.'));
    }).finally(() => {
      if (mounted) setRestoring(false);
    });
    return () => { mounted = false; };
  }, [applyShare]);

  const revoke = useCallback(async () => {
    const pending = shareRef.current;
    if (!pending?.stopping || revoking.current) return;
    revoking.current = true;
    setBusy(true);
    try {
      // Persist the user's choice before the request. Relaunching offline must
      // never resume uploading a share whose Stop button was pressed.
      await AsyncStorage.setItem(ACTIVE_SHARE_KEY, JSON.stringify(pending)).catch(e => logError('sharing:savePendingStop', e));
      await stopShare(pending.code, pending.ownerToken);
      await AsyncStorage.removeItem(ACTIVE_SHARE_KEY);
      if (shareRef.current === pending) applyShare(null);
    } catch (e) {
      logError('sharing:stop', e);
    } finally {
      revoking.current = false;
      setBusy(false);
    }
  }, [applyShare]);

  const stopSharing = useCallback(() => {
    const previous = shareRef.current;
    if (!previous) return;
    stopSharingKeepAlive();
    if (!previous.stopping) applyShare({ ...previous, stopping: true });
    void revoke();
  }, [applyShare, revoke]);

  useEffect(() => {
    if (!share?.stopping) return;
    void revoke();
    const interval = setInterval(() => { void revoke(); }, 15000);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void revoke();
    });
    return () => { clearInterval(interval); listener.remove(); };
  }, [revoke, share]);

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

  useEffect(() => {
    if (!activeShare || resumeRequired) return;
    let current = true;
    const resume = async () => {
      const permitted = await requirePreciseLocation(false);
      if (!current) return;
      setPermissionPaused(!permitted);
      if (!permitted) {
        stopSharingKeepAlive();
        return;
      }
      setLocationEnabled(true);
      await startSharingKeepAlive(translate('Sharing your location'), translate('Tap to open BelizeMap'),
        `${SHARING_URL}/shares/${activeShare.code}`, activeShare.ownerToken, translate('Stop sharing'));
    };
    void resume();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void resume();
    });
    const offStop = onSharingStopRequested(stopSharing);
    return () => {
      current = false;
      listener.remove();
      offStop();
      stopSharingKeepAlive();
    };
  }, [activeShare, resumeRequired, setLocationEnabled, stopSharing]);

  useEffect(() => {
    if (!activeShare || resumeRequired || sharingPushesNatively || permissionPaused) return;
    const interval = setInterval(() => {
      const fix = getPublishableFix(currentPositionRef.current);
      if (!fix) return;
      updateShare(activeShare.code, activeShare.ownerToken, fix.latitude, fix.longitude).catch(e => {
        if (shareRef.current === activeShare && e instanceof SharingHttpError && e.status === 404) stopSharing();
      });
    }, 15000);
    return () => clearInterval(interval);
  }, [activeShare, permissionPaused, resumeRequired, stopSharing]);

  useEffect(() => {
    if (!watchedShare) return;
    const { code, controller } = watchedShare;
    const { signal } = controller;
    const poll = () => {
      getSharedPosition(code, signal)
        .then(pos => {
          if (signal.aborted) return;
          setViewedPosition(pos);
          setViewingError(null);
        })
        .catch(e => {
          if (signal.aborted) return;
          // Same reasoning as the push interval above: a 429 is this
          // device's own shared rate-limit budget, not the share being
          // gone — leave the last-known position and any existing error
          // alone and just retry next tick, rather than blanking a good
          // position and surfacing a raw "Sharing service 429" string.
          if (e instanceof SharingHttpError && e.status === 429) return;
          setViewedPosition(null);
          setViewingError(viewingErrorLabel(e));
          if (e instanceof SharingHttpError && e.status === 404) {
            controller.abort();
            viewingSession.current = null;
            setWatchedShare(null);
          }
        });
    };
    const interval = setInterval(poll, 10000);
    return () => clearInterval(interval);
  }, [watchedShare]);

  useEffect(() => () => viewingSession.current?.abort(), []);

  const toggle = () => {
    if (panelVisible) {
      setPanelVisible(false);
    } else {
      closeUtilityPanels();
      setPanelVisible(true);
    }
  };

  // A single deadline covers the wait even if the provider keeps sending unusable fixes.
  const [startDeadline, setStartDeadline] = useState<number | null>(null);

  const beginShare = useCallback(async (deadline: number) => {
    if (starting.current || shareRef.current) return;
    starting.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!await requirePreciseLocation(false)) {
        setStartDeadline(null);
        setError(translate('Enable precise location in Settings to share your location.'));
        return;
      }
      const fix = getPublishableFix(currentPositionRef.current);
      if (!fix || Date.now() >= deadline) return;
      setStartDeadline(null);
      const owned = await createShare(fix.latitude, fix.longitude);
      try {
        await AsyncStorage.setItem(ACTIVE_SHARE_KEY, JSON.stringify(owned));
      } catch (e) {
        applyShare({ ...owned, stopping: true });
        throw e;
      }
      setResumeRequired(false);
      applyShare(owned);
    } catch (e) {
      setStartDeadline(null);
      logError('sharing:start', e);
      setError(translate('Could not start sharing — try again.'));
    } finally {
      starting.current = false;
      setBusy(false);
    }
  }, [applyShare]);

  useEffect(() => {
    if (startDeadline !== null && getPublishableFix(currentPosition)) {
      void beginShare(startDeadline);
    }
  }, [beginShare, currentPosition, startDeadline]);

  useEffect(() => {
    if (startDeadline === null) return;
    const timeout = setTimeout(() => {
      setStartDeadline(null);
      setError(translate('Waiting for a GPS fix — try again in a moment.'));
    }, Math.max(0, startDeadline - Date.now()));
    return () => clearTimeout(timeout);
  }, [startDeadline]);

  const startSharing = async () => {
    if (restoring || starting.current || shareRef.current || startDeadline !== null) return;
    if (!await requirePreciseLocation()) {
      setError(translate('Enable precise location in Settings to share your location.'));
      return;
    }
    if (!locationEnabled) setLocationEnabled(true);
    setError(null);
    setStartDeadline(Date.now() + FIRST_FIX_WAIT_MS);
  };

  const resumeSharing = async () => {
    if (!activeShare || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!await requirePreciseLocation()) {
        setError(translate('Enable precise location in Settings to share your location.'));
        return;
      }
      await getSharedPosition(activeShare.code);
      if (shareRef.current === activeShare) setResumeRequired(false);
    } catch (e) {
      if (shareRef.current !== activeShare) return;
      if (e instanceof SharingHttpError && e.status === 404) stopSharing();
      else setError(translate('Could not resume sharing. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  };

  const startViewing = async (rawCode: string, onOpened?: () => void) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    viewingSession.current?.abort();
    const controller = new AbortController();
    viewingSession.current = controller;
    setViewedPosition(null);
    setWatchedShare(null);
    setViewingBusy(true);
    setViewingError(null);
    try {
      const pos = await getSharedPosition(code, controller.signal);
      if (controller.signal.aborted) return;
      onOpened?.();
      setViewedPosition(pos);
      setWatchedShare({ code, controller });
    } catch (e) {
      if (controller.signal.aborted) return;
      logError('sharing:view', e);
      viewingSession.current = null;
      setViewingError(viewingErrorLabel(e));
    } finally {
      if (!controller.signal.aborted) setViewingBusy(false);
    }
  };

  const stopViewing = () => {
    viewingSession.current?.abort();
    viewingSession.current = null;
    setWatchedShare(null);
    setViewedPosition(null);
    setViewingError(null);
    setViewingBusy(false);
  };

  return {
    panelVisible,
    toggle,
    close: () => setPanelVisible(false),
    myCode: activeShare?.code ?? null,
    stopPending: !!share?.stopping,
    resumeRequired,
    resumeSharing: () => { void resumeSharing(); },
    busy: busy || startDeadline !== null || restoring,
    error: activeShare && permissionPaused
      ? translate('Enable precise location in Settings to share your location.')
      : error,
    startSharing,
    stopSharing,
    viewedPosition,
    viewingActive: watchedShare !== null,
    viewingBusy,
    viewingError,
    startViewing,
    stopViewing,
  };
}
