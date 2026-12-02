/**
 * WMO Weather interpretation codes (WW) — the fixed, published
 * international standard Open-Meteo's own API returns `weather_code` in
 * (confirmed directly against the live API before writing this, not
 * assumed). A stable public standard, not something that changes, so this
 * is hardcoded rather than fetched.
 */

import type { IconName } from '../ui/Icon';

const SYSTEM_SYMBOLS = {
  sun: 'sun.max',
  'cloud-sun': 'cloud.sun',
  cloud: 'cloud',
  'cloud-fog': 'cloud.fog',
  'cloud-drizzle': 'cloud.drizzle',
  'cloud-rain': 'cloud.rain',
  'cloud-snow': 'cloud.snow',
  'cloud-lightning': 'cloud.bolt',
  thermometer: 'thermometer',
} satisfies Partial<Record<IconName, string>>;

type WeatherIcon = keyof typeof SYSTEM_SYMBOLS;

export function weatherSystemSymbol(icon: WeatherIcon): string {
  return SYSTEM_SYMBOLS[icon];
}

export type WeatherCodeInfo = {
  icon: WeatherIcon;
  label: string;
};

const CODES: Record<number, WeatherCodeInfo> = {
  0: { icon: 'sun', label: 'Clear sky' },
  1: { icon: 'cloud-sun', label: 'Mostly clear' },
  2: { icon: 'cloud-sun', label: 'Partly cloudy' },
  3: { icon: 'cloud', label: 'Overcast' },
  45: { icon: 'cloud-fog', label: 'Fog' },
  48: { icon: 'cloud-fog', label: 'Depositing rime fog' },
  51: { icon: 'cloud-drizzle', label: 'Light drizzle' },
  53: { icon: 'cloud-drizzle', label: 'Drizzle' },
  55: { icon: 'cloud-drizzle', label: 'Dense drizzle' },
  56: { icon: 'cloud-rain', label: 'Freezing drizzle' },
  57: { icon: 'cloud-rain', label: 'Dense freezing drizzle' },
  61: { icon: 'cloud-rain', label: 'Light rain' },
  63: { icon: 'cloud-rain', label: 'Rain' },
  65: { icon: 'cloud-rain', label: 'Heavy rain' },
  66: { icon: 'cloud-rain', label: 'Freezing rain' },
  67: { icon: 'cloud-rain', label: 'Heavy freezing rain' },
  71: { icon: 'cloud-snow', label: 'Light snow' },
  73: { icon: 'cloud-snow', label: 'Snow' },
  75: { icon: 'cloud-snow', label: 'Heavy snow' },
  77: { icon: 'cloud-snow', label: 'Snow grains' },
  80: { icon: 'cloud-rain', label: 'Light rain showers' },
  81: { icon: 'cloud-rain', label: 'Rain showers' },
  82: { icon: 'cloud-rain', label: 'Violent rain showers' },
  85: { icon: 'cloud-snow', label: 'Snow showers' },
  86: { icon: 'cloud-snow', label: 'Heavy snow showers' },
  95: { icon: 'cloud-lightning', label: 'Thunderstorm' },
  96: { icon: 'cloud-lightning', label: 'Thunderstorm with hail' },
  99: { icon: 'cloud-lightning', label: 'Thunderstorm with heavy hail' },
};

export function weatherCodeInfo(code: number): WeatherCodeInfo {
  return CODES[code] ?? { icon: 'thermometer', label: 'Unknown' };
}
