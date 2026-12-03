import React, { createRef } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { CameraRef, GeolocationPosition } from '@maplibre/maplibre-react-native';
import { DEFAULT_CONFIG } from '../remoteConfig/types';
import type { RouteResult } from './api';
import { useNavigationSession } from './useNavigationSession';

jest.mock('./androidNavNotification', () => ({
  useNavLocation: () => null,
  setKeepScreenOn: jest.fn(),
  setNavLocationInterval: jest.fn(),
  stopNavNotificationAfterArrival: jest.fn(),
}));
jest.mock('../voice/useVoiceGuidance', () => ({ useVoiceGuidance: () => ({}) }));

it('clears speed with a stale or imprecise fix and shows it again when GPS recovers', async () => {
  jest.useFakeTimers();
  const noop = () => {};
  const config = {
    ...DEFAULT_CONFIG,
    features: { ...DEFAULT_CONFIG.features, rerouting: false, speedLimit: false, voiceGuidance: false },
    voice: { ...DEFAULT_CONFIG.voice, speedWarnings: false },
  };
  const route: RouteResult = {
    distanceKm: 1.1, durationMin: 2, hasFerry: false, encodedShape: '',
    geometry: { type: 'LineString', coordinates: [[-88.19, 17.49], [-88.19, 17.48]] },
    maneuvers: [],
  };
  const fix: GeolocationPosition = {
    timestamp: Date.now(),
    coords: { latitude: 17.49, longitude: -88.19, altitude: null, altitudeAccuracy: null, heading: null, accuracy: 4, speed: 20 },
  };
  const cameraRef = createRef<CameraRef>();
  let session!: ReturnType<typeof useNavigationSession>;
  let view!: ReactTestRenderer;
  function Probe({ position }: { position: GeolocationPosition }) {
    session = useNavigationSession({
      route, destination: { lat: 17.48, lon: -88.19 }, currentPosition: position, config, cameraRef,
      costing: 'auto', lang: 'en', reduceMotion: true, locationEnabled: true, setLocationEnabled: noop, setRoute: noop,
      preferPaved: false,
    });
    return null;
  }
  try {
    await act(async () => { view = create(<Probe position={fix} />); });
    await act(async () => { session.start(); });
    expect(session.guidanceStatus).toBe('ready');
    expect(session.speedMph).toBeGreaterThan(40);
    await act(async () => { await jest.advanceTimersByTimeAsync(31_000); });
    expect(session.guidanceStatus).toBe('waiting');
    expect(session.speedMph).toBeNull();

    const recovered = { ...fix, timestamp: Date.now() };
    await act(async () => { view.update(<Probe position={recovered} />); });
    expect(session.guidanceStatus).toBe('ready');
    expect(session.speedMph).toBeGreaterThan(40);
    await act(async () => { view.update(<Probe position={{ ...recovered, coords: { ...fix.coords, accuracy: 1400 } }} />); });
    expect(session.guidanceStatus).toBe('waiting');
    expect(session.speedMph).toBeNull();
  } finally {
    await act(async () => { view?.unmount(); });
    jest.useRealTimers();
  }
});
