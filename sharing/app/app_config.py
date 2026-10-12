"""
Typed remote configuration for the mobile app (served by main.py's
GET /config, edited from the /admin console).

Deliberately a closed, typed schema — explicit fields with bounds — rather
than free-form JSON, so a typo in the console can't ship a value the app
doesn't understand or a number that breaks the map: pydantic rejects it with
a 422 before it's ever stored. The admin page builds its form from this
model's own JSON schema, so adding a field here adds it to the console
automatically.

Two things this must never carry, by design: backend base URLs (a
compromised/mistaken console must not be able to redirect the app's traffic
or tile requests elsewhere) and any secret/API key. The app also bundles the
same defaults (mobile/src/config/remoteConfig.ts) and works fully with this
service unreachable.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Features(_Strict):
    """Master on/off switches. Off hides the entry point; it never deletes
    user data."""

    directions: bool = Field(True, title="Directions & navigation")
    meetup: bool = Field(True, title="Meet Up (fair meeting point)")
    measure: bool = Field(True, title="Measure tool")
    categories: bool = Field(True, title="Category chips")
    satellite: bool = Field(True, title="Satellite basemap toggle")
    weather: bool = Field(True, title="Weather")
    savedLists: bool = Field(True, title="Saved/shared lists")
    offlineMaps: bool = Field(True, title="Offline maps")
    locationSharing: bool = Field(True, title="Live location sharing")
    hazards: bool = Field(True, title="Road hazards")
    ferries: bool = Field(True, title="Ferry schedules")
    diveSites: bool = Field(True, title="Dive sites")
    emergency: bool = Field(True, title="Hurricanes & emergency info")
    seasonal: bool = Field(True, title="Seasonal highlights")
    festivals: bool = Field(True, title="Festivals & events")
    plusCodes: bool = Field(True, title="Plus Codes")
    homeWork: bool = Field(True, title="Home / Work shortcuts")
    gpx: bool = Field(True, title="GPX export/import")
    voiceGuidance: bool = Field(True, title="Voice guidance (spoken turns)")
    rerouting: bool = Field(True, title="Automatic rerouting when you leave the route")
    routeAlternatives: bool = Field(True, title="Offer alternative routes")
    speedLimit: bool = Field(True, title="Speed-limit display")
    errorReporting: bool = Field(False, title="Send anonymous crash/error reports")


class Voice(_Strict):
    enabledByDefault: bool = Field(True, title="Voice on by default when navigation starts")
    speedWarnings: bool = Field(
        True,
        title="Spoken speed-limit warnings",
        description="Say \"Speed limit N. Please slow down.\" when sustained speed is well over the posted limit.",
    )
    engine: Literal["device", "cloud"] = Field(
        "device",
        title="Speech engine",
        description="device = the phone's built-in speech (free, instant, works offline). "
        "cloud = backend TTS proxy (needs TTS_API_KEY on the server; falls back to device).",
    )
    cloudModel: str = Field(
        "openai/gpt-4o-mini-tts-2025-12-15",
        max_length=80,
        title="Cloud TTS model id",
        description="OpenAI-compatible /audio/speech model (OpenRouter or a self-hosted gateway). "
        "Only used when engine = cloud.",
    )
    rate: float = Field(1.0, ge=0.5, le=1.5, title="Speaking rate (1.0 = normal)")


class Navigation(_Strict):
    driveAnnounceFarM: int = Field(500, ge=100, le=2000, title="Driving: first announcement (m before turn)")
    driveAnnounceNearM: int = Field(150, ge=30, le=500, title="Driving: second announcement (m)")
    walkAnnounceFarM: int = Field(80, ge=20, le=400, title="Walking/cycling: first announcement (m)")
    walkAnnounceNearM: int = Field(25, ge=10, le=100, title="Walking/cycling: second announcement (m)")
    maneuverAdvanceM: int = Field(30, ge=10, le=100, title="Distance at which a turn counts as reached (m)")
    offRouteDriveM: int = Field(50, ge=20, le=200, title="Off-route tolerance: driving (m)")
    offRouteBikeM: int = Field(30, ge=15, le=150, title="Off-route tolerance: cycling (m)")
    offRouteWalkM: int = Field(20, ge=10, le=100, title="Off-route tolerance: walking (m)")
    offRouteMisses: int = Field(10, ge=3, le=30, title="Off-route fixes before rerouting (moving counts double)")
    offRouteMinSeconds: int = Field(4, ge=1, le=30, title="Minimum seconds off route before rerouting")
    rerouteMinIntervalS: int = Field(10, ge=3, le=120, title="Minimum seconds between reroutes")
    arrivalDriveM: int = Field(20, ge=5, le=100, title="Arrival distance: driving (m)")
    arrivalWalkM: int = Field(15, ge=5, le=100, title="Arrival distance: walking/cycling (m)")


class MapSettings(_Strict):
    model_config = ConfigDict(extra="forbid", title="Map")

    minZoom: float = Field(7, ge=3, le=14, title="Minimum zoom (7 = whole country on screen)")
    maxZoom: float = Field(19, ge=14, le=22, title="Maximum zoom")
    categorySearchRadiusKm: int = Field(8, ge=1, le=50, title="Category browse radius (km)")


class Banner(_Strict):
    """A message shown at the top of the app — maintenance notices, hurricane
    advisories, a heads-up about a closed road. Off by default."""

    enabled: bool = Field(False, title="Show banner")
    level: Literal["info", "warning"] = Field("info", title="Style")
    message: str = Field("", max_length=240, title="Message (English)")
    messageEs: str = Field("", max_length=240, title="Message (Spanish)")


class AppConfig(_Strict):
    features: Features = Features()
    voice: Voice = Voice()
    navigation: Navigation = Navigation()
    map: MapSettings = MapSettings()
    banner: Banner = Banner()
    defaultLanguage: Literal["auto", "en", "es"] = Field("auto", title="Default language for new installs")


DEFAULTS = AppConfig()
