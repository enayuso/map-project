import { withRequestTimeout } from '../network/request';

// The free hosted endpoint is for non-commercial use.
// Keep this integration available only in the local development build.
const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

export type CurrentWeather = {
  tempC: number;
  weatherCode: number;
  windKmh: number;
  humidityPct: number;
  conditionTime?: number;
};

export async function fetchCurrentWeather(lat: number, lon: number): Promise<CurrentWeather> {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: 'temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m',
    timezone: 'America/Belize',
    timeformat: 'unixtime',
  });
  return withRequestTimeout(async signal => {
    const res = await fetch(`${OPEN_METEO_URL}?${params}`, { signal });
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    const { current } = await res.json();
    const values = [current?.temperature_2m, current?.weather_code, current?.wind_speed_10m, current?.relative_humidity_2m];
    if (!values.every(Number.isFinite)) throw new Error('Missing weather conditions');
    return {
      tempC: current.temperature_2m,
      weatherCode: current.weather_code,
      windKmh: current.wind_speed_10m,
      humidityPct: current.relative_humidity_2m,
      conditionTime: Number.isFinite(current.time) ? current.time * 1000 : undefined,
    };
  }, 6500);
}

export type TempUnit = 'C' | 'F';

/** Converts and formats for display — fetchCurrentWeather always returns
 * Celsius (Open-Meteo's default, and the value this project stores/passes
 * around internally); the unit toggle is purely a display concern, not
 * worth a second network request to re-fetch in a different unit. */
export function formatTemp(tempC: number, unit: TempUnit): string {
  const value = unit === 'F' ? tempC * (9 / 5) + 32 : tempC;
  return `${Math.round(value)}°${unit}`;
}
