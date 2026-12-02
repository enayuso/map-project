from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
import requests
from fastapi.testclient import TestClient

import main
import weather_proxy as gateway


class ProviderResponse:
    status_code = 200

    def __init__(self, current=None):
        self.current = current if current is not None else {"temperature_2m": 26}

    def json(self):
        return {"current": {**self.current, "apikey": "test-key"}, "unexpected": "test-key"}


@pytest.fixture
def client():
    with TestClient(main.app) as test_client:
        yield test_client


def test_public_capabilities_and_routes_are_disabled_without_credentials(monkeypatch, client):
    monkeypatch.setattr(main, "weather_proxy", gateway.WeatherProxy("", air_quality=True))
    monkeypatch.setattr(main, "_load_config", lambda: (main.CONFIG_DEFAULTS, None))
    result = client.get("/config")
    assert result.status_code == 200
    assert result.json()["capabilities"] == {"weatherForecast": False, "weatherAirQuality": False}
    assert client.get("/weather/forecast?lat=17.5&lon=-88.2").status_code == 404
    assert client.get("/weather/air-quality?lat=17.5&lon=-88.2").status_code == 404


def test_gateway_calls_only_approved_endpoints_and_keeps_the_key_server_side(monkeypatch, client):
    calls = []

    def provider(url, **kwargs):
        calls.append((url, kwargs))
        return ProviderResponse({"us_aqi_pm10": 9}) if "/air-quality" in url else ProviderResponse()

    monkeypatch.setattr(main, "weather_proxy", gateway.WeatherProxy("test-key", air_quality=True))
    monkeypatch.setattr(main, "_load_config", lambda: (main.CONFIG_DEFAULTS, None))
    monkeypatch.setattr(gateway.requests, "get", provider)
    config = client.get("/config")
    assert config.json()["capabilities"] == {"weatherForecast": True, "weatherAirQuality": True}
    assert "test-key" not in config.text
    assert client.get("/weather/forecast?lat=37.5&lon=127.0").status_code == 422
    forecast = client.get("/weather/forecast?lat=17.503&lon=-88.201&current=unapproved")
    air = client.get("/weather/air-quality?lat=17.501&lon=-88.202")
    assert forecast.json() == {"current": {"temperature_2m": 26}}
    assert air.json() == {"current": {"us_aqi_pm10": 9}}
    assert "test-key" not in forecast.text
    assert [url for url, _ in calls] == [
        "https://customer-api.open-meteo.com/v1/forecast",
        "https://customer-air-quality-api.open-meteo.com/v1/air-quality",
    ]
    options = calls[0][1]
    assert options["allow_redirects"] is False
    assert options["params"]["apikey"] == "test-key"
    assert options["params"]["latitude"] == 17.5
    assert options["params"]["longitude"] == -88.2
    assert options["params"]["timezone"] == "America/Belize"
    assert options["params"]["current"] != "unapproved"
    assert calls[1][1]["params"]["domains"] == "cams_global"


def test_requests_for_the_same_cell_share_work_until_cache_expiry(monkeypatch):
    count = 0
    now = 100
    entered = Event()
    release = Event()

    def provider(*args, **kwargs):
        nonlocal count
        count += 1
        entered.set()
        assert release.wait(timeout=2)
        return ProviderResponse()

    monkeypatch.setattr(gateway, "monotonic", lambda: now)
    monkeypatch.setattr(gateway.requests, "get", provider)
    proxy = gateway.WeatherProxy("test-key")
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(proxy.fetch, "forecast", 17.501, -88.201)
        assert entered.wait(timeout=2)
        second = pool.submit(proxy.fetch, "forecast", 17.502, -88.202)
        release.set()
        assert first.result(timeout=2) == second.result(timeout=2)
    assert count == 1
    now += gateway.CACHE_SECONDS + 1
    proxy.fetch("forecast", 17.5, -88.2)
    assert count == 2


def test_provider_failure_hides_details_and_allows_retry(monkeypatch, client):
    monkeypatch.setattr(main, "weather_proxy", gateway.WeatherProxy("test-key"))

    def fail(*args, **kwargs):
        raise requests.RequestException("provider request URL contained test-key")

    monkeypatch.setattr(gateway.requests, "get", fail)
    result = client.get("/weather/forecast?lat=17.5&lon=-88.2")
    assert result.status_code == 502
    assert result.json() == {"detail": "Weather provider unavailable"}
    monkeypatch.setattr(gateway.requests, "get", lambda *args, **kwargs: ProviderResponse())
    assert client.get("/weather/forecast?lat=17.5&lon=-88.2").status_code == 200
