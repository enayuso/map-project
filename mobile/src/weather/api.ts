import { FREE_WEATHER_AVAILABLE, SHARING_URL } from '../config';
import { withRequestTimeout } from '../network/request';

// The hosted free endpoints are enabled only in development (see config.ts).
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
export const WEATHER_TIME_ZONE = 'America/Belize';

type Hour = { time: number; tempC: number; code: number; rainPct?: number; isDay: boolean };
type Day = { time: number; lowC: number; highC: number; code: number; rainPct?: number };

export type CurrentWeather = {
  tempC: number;
  feelsLikeC?: number;
  weatherCode: number;
  isDay: boolean;
  windKmh: number;
  humidityPct: number;
  conditionTime: number;
  hourly: Hour[];
  daily: Day[];
};

export type AirQuality = { pm10?: number; pm25?: number };
type Series = Record<string, Array<number | null> | undefined>;
type Observation = Record<string, number | null | undefined>;

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function parseForecast(data: { current?: Observation; hourly?: Series; daily?: Series }): CurrentWeather {
  const { current, hourly, daily } = data;
  const tempC = number(current?.temperature_2m);
  const weatherCode = number(current?.weather_code);
  const windKmh = number(current?.wind_speed_10m);
  const humidityPct = number(current?.relative_humidity_2m);
  const timestamp = number(current?.time);
  if (tempC === undefined || weatherCode === undefined || windKmh === undefined ||
    humidityPct === undefined || timestamp === undefined) {
    throw new Error('Missing weather conditions');
  }
  const hourItems = Array.isArray(hourly?.time) ? hourly.time.flatMap((time, index) => {
    const temperature = number(hourly.temperature_2m?.[index]);
    const code = number(hourly.weather_code?.[index]);
    if (time == null || !Number.isFinite(time) || time < Math.floor(timestamp / 3600) * 3600 ||
      temperature === undefined || code === undefined) return [];
    return [{
      time: time * 1000, tempC: temperature, code,
      isDay: hourly.is_day?.[index] !== 0,
      rainPct: number(hourly.precipitation_probability?.[index]),
    }];
  }).slice(0, 24) : [];
  const dayItems = Array.isArray(daily?.time) ? daily.time.flatMap((time, index) => {
    const lowC = number(daily.temperature_2m_min?.[index]);
    const highC = number(daily.temperature_2m_max?.[index]);
    const code = number(daily.weather_code?.[index]);
    if (time == null || !Number.isFinite(time) || lowC === undefined || highC === undefined || code === undefined) return [];
    return [{
      time: time * 1000, lowC, highC, code,
      rainPct: number(daily.precipitation_probability_max?.[index]),
    }];
  }).slice(0, 7) : [];
  return {
    tempC, weatherCode, windKmh, humidityPct, feelsLikeC: number(current?.apparent_temperature),
    isDay: current?.is_day !== 0, conditionTime: timestamp * 1000, hourly: hourItems, daily: dayItems,
  };
}

function locationParams(lat: number, lon: number) {
  return {
    latitude: String(lat), longitude: String(lon),
    timezone: WEATHER_TIME_ZONE, timeformat: 'unixtime',
  };
}

export function weatherRequestUrl(
  product: 'forecast' | 'air-quality',
  lat: number,
  lon: number,
  prototypeParams: URLSearchParams,
  prototype: boolean,
): string {
  if (prototype) {
    const base = product === 'forecast' ? FORECAST_URL : AIR_QUALITY_URL;
    return `${base}?${prototypeParams}`;
  }
  const query = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  return `${SHARING_URL}/weather/${product}?${query}`;
}

export async function fetchCurrentWeather(lat: number, lon: number, parent?: AbortSignal): Promise<CurrentWeather> {
  const params = new URLSearchParams({
    ...locationParams(lat, lon),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m,is_day',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
    daily: 'weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max',
    forecast_hours: '24',
    forecast_days: '7',
  });
  return withRequestTimeout(async signal => {
    const res = await fetch(weatherRequestUrl('forecast', lat, lon, params, FREE_WEATHER_AVAILABLE), { signal });
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    return parseForecast(await res.json());
  }, 6500, parent);
}

export async function fetchAirQuality(lat: number, lon: number, parent?: AbortSignal): Promise<AirQuality> {
  const params = new URLSearchParams({
    ...locationParams(lat, lon),
    current: 'us_aqi_pm10,us_aqi_pm2_5',
    domains: 'cams_global',
    forecast_days: '1',
  });
  return withRequestTimeout(async signal => {
    const res = await fetch(weatherRequestUrl('air-quality', lat, lon, params, FREE_WEATHER_AVAILABLE), { signal });
    if (!res.ok) throw new Error(`Open-Meteo air quality ${res.status}`);
    const { current } = await res.json();
    return { pm10: number(current?.us_aqi_pm10), pm25: number(current?.us_aqi_pm2_5) };
  }, 6200, parent);
}

const AQI_BANDS = [
  [50, 'Good'], [100, 'Moderate'], [150, 'Unhealthy for sensitive groups'],
  [200, 'Unhealthy'], [300, 'Very unhealthy'], [Infinity, 'Hazardous'],
] as const;

export function airQualityBand(value: number) {
  const index = AQI_BANDS.findIndex(([max]) => Math.round(value) <= max);
  return { index, label: AQI_BANDS[index]?.[1] ?? 'Hazardous' };
}

export type TempUnit = 'C' | 'F';

export function formatTemp(tempC: number, unit: TempUnit, suffix = true): string {
  const value = unit === 'F' ? tempC * (9 / 5) + 32 : tempC;
  return `${Math.round(value)}°${suffix ? unit : ''}`;
}
