import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GeolocationPosition } from '@maplibre/maplibre-react-native';
import { translate } from '../i18n/translate';
import { createShare, getSharedPosition, SharingHttpError } from './api';
import { useSharing } from './useSharing';

jest.mock('./api', () => ({
  ...jest.requireActual('./api'),
  createShare: jest.fn(),
  getSharedPosition: jest.fn(),
}));
jest.mock('../errors/logger', () => ({ logError: jest.fn() }));
jest.mock('../routing/androidNavNotification', () => ({
  requirePreciseLocation: async () => true,
  sharingPushesNatively: true,
  startSharingKeepAlive: jest.fn(),
  stopSharingKeepAlive: jest.fn(),
  onSharingStopRequested: () => () => {},
}));

const noop = () => {};
let sharing: ReturnType<typeof useSharing>;
let view: ReactTestRenderer;

function Probe({ fix }: { fix?: GeolocationPosition }) {
  sharing = useSharing(true, noop, fix, noop);
  return null;
}

function positionFix(ageMs: number, accuracy: number): GeolocationPosition {
  return {
    timestamp: Date.now() - ageMs,
    coords: { latitude: 17.49, longitude: -88.19, accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
  };
}
const sharedPosition = {
  lat: 17.49, lon: -88.19, label: null,
  updatedAt: '2026-12-03T12:00:00.000Z', expiresAt: '2026-12-03T18:00:00.000Z',
};

beforeEach(async () => {
  jest.resetAllMocks();
  jest.useFakeTimers();
  await AsyncStorage.clear();
});

afterEach(async () => {
  await act(async () => view?.unmount());
  jest.useRealTimers();
});

it('waits through cached and imprecise fixes and starts once when a fresh fix arrives', async () => {
  jest.mocked(createShare).mockResolvedValueOnce({
    code: 'ABC123', expiresAt: sharedPosition.expiresAt, ownerToken: 'test-only-owner',
  });
  await act(async () => { view = create(<Probe fix={positionFix(600_000, 4)} />); });
  await act(async () => { await sharing.startSharing(); });
  expect(createShare).not.toHaveBeenCalled();
  expect(sharing.busy).toBe(true);
  await act(async () => { view.update(<Probe fix={positionFix(100, 1400)} />); });
  expect(createShare).not.toHaveBeenCalled();
  await act(async () => { view.update(<Probe fix={positionFix(100, 4)} />); });
  expect(createShare).toHaveBeenCalledTimes(1);
  expect(createShare).toHaveBeenCalledWith(17.49, -88.19);
  expect(sharing.myCode).toBe('ABC123');
});

it('keeps the first-fix deadline across location updates', async () => {
  await act(async () => { view = create(<Probe />); });
  await act(async () => { await sharing.startSharing(); });
  await act(async () => { await jest.advanceTimersByTimeAsync(19_000); });
  await act(async () => { view.update(<Probe fix={positionFix(0, 1400)} />); });
  await act(async () => { await jest.advanceTimersByTimeAsync(1_000); });
  expect(sharing.busy).toBe(false);
  expect(sharing.error).toBe('Waiting for a GPS fix — try again in a moment.');
  await act(async () => { view.update(<Probe fix={positionFix(0, 4)} />); });
  expect(createShare).not.toHaveBeenCalled();
});

it('aborts a pending poll when viewing stops and ignores the late result', async () => {
  let completePoll!: (result: typeof sharedPosition) => void;
  const poll = new Promise<typeof sharedPosition>(resolve => { completePoll = resolve; });
  jest.mocked(getSharedPosition).mockResolvedValueOnce(sharedPosition).mockReturnValueOnce(poll);
  await act(async () => { view = create(<Probe />); });
  await act(async () => { await sharing.startViewing('abc123'); });
  await act(async () => { await jest.advanceTimersByTimeAsync(10_000); });
  const signal = jest.mocked(getSharedPosition).mock.calls[1][1];
  expect(signal?.aborted).toBe(false);
  await act(async () => {
    sharing.stopViewing();
    completePoll({ ...sharedPosition, lon: -88.25 });
  });
  expect(signal?.aborted).toBe(true);
  expect(sharing.viewedPosition).toBeNull();
  expect(sharing.viewingActive).toBe(false);
});

it('dismisses the code keyboard only when a location opens', async () => {
  const onOpened = jest.fn();
  jest.mocked(getSharedPosition)
    .mockRejectedValueOnce(new SharingHttpError(404, 'Unknown code'))
    .mockResolvedValueOnce(sharedPosition);
  await act(async () => { view = create(<Probe />); });
  await act(async () => { await sharing.startViewing('INVALID', onOpened); });
  expect(onOpened).not.toHaveBeenCalled();
  await act(async () => { await sharing.startViewing('ABC123', onOpened); });
  expect(onOpened).toHaveBeenCalledTimes(1);
  expect(sharing.viewingActive).toBe(true);
});

it('ends an expired watch and displays the error in the active language', async () => {
  jest.mocked(getSharedPosition).mockResolvedValueOnce(sharedPosition)
    .mockRejectedValueOnce(new SharingHttpError(404, 'Untranslated backend diagnostic'));
  await act(async () => { view = create(<Probe />); });
  await act(async () => { await sharing.startViewing('ABC123'); });
  await act(async () => { await jest.advanceTimersByTimeAsync(10_000); });
  expect(sharing.viewingActive).toBe(false);
  expect(sharing.viewedPosition).toBeNull();
  expect(translate(sharing.viewingError!, undefined, 'es')).toBe('Este código no es válido o ya venció.');
  await act(async () => { await jest.advanceTimersByTimeAsync(20_000); });
  expect(getSharedPosition).toHaveBeenCalledTimes(2);
});
