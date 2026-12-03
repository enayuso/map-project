import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { fetchAirQuality, fetchCurrentWeather, type CurrentWeather } from './api';
import { reverseGeocode } from '../search/api';
import { useWeather } from './useWeather';

jest.mock('./api', () => ({ fetchAirQuality: jest.fn(), fetchCurrentWeather: jest.fn() }));
jest.mock('./tempUnitPreference', () => ({
  getTempUnitPreference: async () => 'C',
  setTempUnitPreference: async () => {},
}));
jest.mock('../search/api', () => ({ reverseGeocode: jest.fn().mockRejectedValue(new Error('Unavailable')) }));

it('suspends forecast requests during navigation and backgrounding, then uses the latest map center', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-03T00:00:00Z'));
  const originalAppState = AppState.currentState;
  AppState.currentState = 'active';
  let view: ReactTestRenderer | undefined;
  let weather!: ReturnType<typeof useWeather>;
  let appStateChanged!: (state: AppStateStatus) => void;
  const remove = jest.fn();
  const addListener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    appStateChanged = listener;
    return { remove };
  });
  const request = jest.mocked(fetchCurrentWeather).mockImplementation(() => new Promise(() => {}));

  function Probe({ browsing, enabled }: { browsing: boolean; enabled: boolean }) {
    weather = useWeather([-88.201, 17.501], () => {}, { browsing, enabled, allowAirQuality: false, initialZoom: 13 });
    return null;
  }

  try {
    await act(async () => { view = create(<Probe browsing enabled />); });
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenLastCalledWith(17.5, -88.2, expect.anything());
    expect(weather.locationName).toBe('Belize City');
    const first = request.mock.calls[0][2];

    await act(async () => { view?.update(<Probe browsing={false} enabled />); });
    expect(first?.aborted).toBe(true);
    await act(async () => {
      weather.onMapSettled([-88.564, 18.081], 13);
      appStateChanged('background');
      view?.update(<Probe browsing enabled />);
      jest.advanceTimersByTime(16 * 60_000);
    });
    expect(request).toHaveBeenCalledTimes(1);

    await act(async () => { appStateChanged('active'); });
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(18.08, -88.56, expect.anything());
    expect(fetchAirQuality).not.toHaveBeenCalled();

    await act(async () => { view?.update(<Probe browsing enabled={false} />); });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(weather.loading).toBe(false);
  } finally {
    await act(async () => view?.unmount());
    addListener.mockRestore();
    AppState.currentState = originalAppState;
    request.mockReset();
    jest.useRealTimers();
  }
});

it('keeps nearby conditions through a zoom, hides them at 1 km, and resolves the new map center', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-12-03T00:00:00Z'));
  const originalAppState = AppState.currentState;
  AppState.currentState = 'active';
  const addListener = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  const forecast: CurrentWeather = {
    tempC: 28, weatherCode: 0, isDay: true, windKmh: 7, humidityPct: 60,
    conditionTime: 0, hourly: [], daily: [],
  };
  const request = jest.mocked(fetchCurrentWeather).mockResolvedValue(forecast);
  const reverse = jest.mocked(reverseGeocode).mockImplementation(async (lat, lon) => {
    const name = lat >= 18 ? 'Orange Walk Town' : 'Belize City';
    return { id: name, name, locality: name, subtitle: '', lat, lon, kind: 'place' };
  });
  let view: ReactTestRenderer | undefined;
  let weather!: ReturnType<typeof useWeather>;
  function Probe() {
    weather = useWeather([-88.208, 17.501], () => {}, {
      enabled: true, browsing: true, allowAirQuality: false, initialZoom: 13,
    });
    return null;
  }
  try {
    await act(async () => { view = create(<Probe />); });
    await act(async () => { await jest.advanceTimersByTimeAsync(500); });
    expect(weather.weather?.tempC).toBe(28);
    expect(weather.locationName).toBe('Belize City');
    await act(async () => weather.onMapSettled([-88.212, 17.501], 13.5));
    expect(weather.weather?.tempC).toBe(28);
    await act(async () => weather.onMapZoom(12, 17.501));
    await act(async () => weather.onMapSettled([-88.564, 18.081], 12));
    await act(async () => { await jest.advanceTimersByTimeAsync(500); });
    expect(weather.available).toBe(false);
    expect(weather.widgetWeather?.tempC).toBe(28);
    expect(request).toHaveBeenCalledTimes(1);

    await act(async () => weather.onMapSettled([-88.564, 18.081], 13));
    expect(weather.weather).toBeNull();
    await act(async () => { await jest.advanceTimersByTimeAsync(500); });
    expect(weather.locationName).toBe('Orange Walk Town');
    expect(reverse).toHaveBeenLastCalledWith(18.081, -88.564, expect.anything());
    expect(request).toHaveBeenLastCalledWith(18.08, -88.56, expect.anything());
  } finally {
    await act(async () => view?.unmount());
    request.mockReset();
    reverse.mockReset().mockRejectedValue(new Error('Unavailable'));
    addListener.mockRestore();
    AppState.currentState = originalAppState;
    jest.useRealTimers();
  }
});
