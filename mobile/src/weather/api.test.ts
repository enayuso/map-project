import { SHARING_URL } from '../config';
import { airQualityBand, formatTemp, parseForecast, weatherRequestUrl } from './api';

describe('formatTemp', () => {
  it('passes Celsius through, rounded, with the C suffix', () => {
    expect(formatTemp(27.4, 'C')).toBe('27°C');
    expect(formatTemp(27.6, 'C')).toBe('28°C');
  });

  it('converts to Fahrenheit correctly, rounded, with the F suffix', () => {
    expect(formatTemp(0, 'F')).toBe('32°F');
    expect(formatTemp(100, 'F')).toBe('212°F');
    expect(formatTemp(27, 'F')).toBe('81°F'); // 27*9/5+32 = 80.6 -> rounds to 81
  });

  it('handles negative temperatures', () => {
    expect(formatTemp(-40, 'C')).toBe('-40°C');
    expect(formatTemp(-40, 'F')).toBe('-40°F'); // the one point C and F agree
  });
});

describe('weather forecasts', () => {
  const current = {
    time: 1_796_224_500,
    temperature_2m: 26,
    apparent_temperature: 32,
    weather_code: 53,
    wind_speed_10m: 2,
    relative_humidity_2m: 92,
    is_day: 1,
  };

  it('keeps the current forecast hour, excludes earlier hours and preserves zero rain probability', () => {
    const result = parseForecast({
      current,
      hourly: {
        time: [1_796_220_000, 1_796_223_600, 1_796_227_200],
        temperature_2m: [25, 26, null],
        weather_code: [3, 2, 3],
        is_day: [0, 1, 1],
        precipitation_probability: [10, 0, 20],
      },
    });
    expect(result.hourly).toEqual([{ time: 1_796_223_600_000, tempC: 26, code: 2, rainPct: 0, isDay: true }]);
    expect(result.feelsLikeC).toBe(32);
    expect(result.daily).toEqual([]);
  });

  it('keeps current conditions when the daily forecast contains partial rows', () => {
    const result = parseForecast({
      current,
      daily: {
        time: [1_796_191_200, 1_796_277_600],
        temperature_2m_min: [24, 24],
        temperature_2m_max: [27, null],
        weather_code: [61, 3],
        precipitation_probability_max: [75, null],
      },
    });
    expect(result.daily).toEqual([{ time: 1_796_191_200_000, lowC: 24, highC: 27, code: 61, rainPct: 75 }]);
    expect(() => parseForecast({ current: { ...current, temperature_2m: null } })).toThrow('Missing weather conditions');
  });

  it('uses U.S. AQI category boundaries', () => {
    expect([50, 51, 100, 101, 151, 201, 301].map(aqi => airQualityBand(aqi).index)).toEqual([0, 1, 1, 2, 3, 4, 5]);
  });
});

it('routes releases through the app gateway and limits the query to coordinates', () => {
  const prototypeQuery = new URLSearchParams({ current: 'temperature_2m' });
  expect(weatherRequestUrl('forecast', 17.5, -88.2, prototypeQuery, false))
    .toBe(`${SHARING_URL}/weather/forecast?lat=17.5&lon=-88.2`);
  expect(weatherRequestUrl('air-quality', 17.5, -88.2, prototypeQuery, true))
    .toBe('https://air-quality-api.open-meteo.com/v1/air-quality?current=temperature_2m');
});
