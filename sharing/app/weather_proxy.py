"""Weather gateway for the licensed Open-Meteo customer endpoints."""

import os
from collections import OrderedDict
from concurrent.futures import Future
from threading import Lock
from time import monotonic

import requests

CUSTOMER_ENDPOINTS = {
    "forecast": "https://customer-api.open-meteo.com/v1/forecast",
    "air-quality": "https://customer-air-quality-api.open-meteo.com/v1/air-quality",
}

COMMON_PARAMS = {"timezone": "America/Belize", "timeformat": "unixtime"}

PRODUCT_PARAMS = {
    "forecast": {
        "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m,is_day",
        "hourly": "temperature_2m,weather_code,precipitation_probability,is_day",
        "daily": "weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max",
        "forecast_hours": 24,
        "forecast_days": 7,
    },
    "air-quality": {
        "current": "us_aqi_pm10,us_aqi_pm2_5",
        "domains": "cams_global",
        "forecast_days": 1,
    },
}

CACHE_SECONDS = 12 * 60
CACHE_LIMIT = 512


class WeatherUnavailable(Exception):
    """Public-safe error raised when the configured weather product fails."""


class WeatherProxy:
    def __init__(self, api_key: str, air_quality: bool = False):
        self._api_key = api_key
        self._air_quality = bool(api_key and air_quality)
        self._cache = OrderedDict()
        self._in_flight = {}
        self._lock = Lock()

    @classmethod
    def from_environment(cls):
        return cls(
            os.environ.get("OPEN_METEO_CUSTOMER_KEY", "").strip(),
            os.environ.get("OPEN_METEO_AIR_QUALITY", "").strip().lower() == "true",
        )

    def capabilities(self) -> dict:
        return {"weatherForecast": bool(self._api_key), "weatherAirQuality": self._air_quality}

    def available(self, product: str) -> bool:
        return (product == "forecast" and bool(self._api_key)) or (product == "air-quality" and self._air_quality)

    def fetch(self, product: str, lat: float, lon: float) -> dict:
        if not self.available(product):
            raise WeatherUnavailable("Weather product unavailable")

        # Reuse forecasts for nearby positions and send only the grid cell overseas.
        cell = (product, round(lat * 50) / 50, round(lon * 50) / 50)
        with self._lock:
            cached = self._cache.get(cell)
            if cached and monotonic() - cached[0] < CACHE_SECONDS:
                self._cache.move_to_end(cell)
                return cached[1]
            pending = self._in_flight.get(cell)
            if pending is None:
                current = Future()
                self._in_flight[cell] = current
        if pending is not None:
            try:
                return pending.result(timeout=5.5)
            except TimeoutError:
                raise WeatherUnavailable("Weather provider unavailable") from None

        try:
            result = self._request(product, cell[1], cell[2])
            with self._lock:
                self._cache[cell] = (monotonic(), result)
                self._cache.move_to_end(cell)
                while len(self._cache) > CACHE_LIMIT:
                    self._cache.popitem(last=False)
            current.set_result(result)
            return result
        except Exception as error:
            current.set_exception(error)
            raise
        finally:
            with self._lock:
                self._in_flight.pop(cell, None)

    def _request(self, product: str, lat: float, lon: float) -> dict:
        try:
            response = requests.get(
                CUSTOMER_ENDPOINTS[product],
                params={
                    **COMMON_PARAMS,
                    **PRODUCT_PARAMS[product],
                    "latitude": lat,
                    "longitude": lon,
                    "apikey": self._api_key,
                },
                allow_redirects=False,
                timeout=(1.5, 3.5),
            )
            if response.status_code != 200:
                raise WeatherUnavailable("Weather provider unavailable")
            result = response.json()
            if not isinstance(result, dict) or not isinstance(result.get("current"), dict):
                raise WeatherUnavailable("Invalid provider response")
            sections = ("current", "hourly", "daily") if product == "forecast" else ("current",)
            payload = {}
            for section in sections:
                received = result.get(section)
                if isinstance(received, dict):
                    allowed = ["time", *PRODUCT_PARAMS[product][section].split(",")]
                    payload[section] = {field: received[field] for field in allowed if field in received}
            return payload
        except (requests.RequestException, ValueError):
            # Provider exceptions can include the credential-bearing request URL.
            raise WeatherUnavailable("Weather provider unavailable") from None
