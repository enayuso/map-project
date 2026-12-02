/**
 * Mirror of sharing/app/app_config.py's AppConfig. The backend is the
 * source of truth for bounds; this file is the app's bundled copy of the
 * shape and DEFAULTS, so the app behaves identically with the backend
 * unreachable and on a first launch with nothing cached.
 */
export type Features = {
  directions: boolean;
  meetup: boolean;
  measure: boolean;
  categories: boolean;
  satellite: boolean;
  weather: boolean;
  savedLists: boolean;
  offlineMaps: boolean;
  locationSharing: boolean;
  hazards: boolean;
  ferries: boolean;
  diveSites: boolean;
  emergency: boolean;
  seasonal: boolean;
  festivals: boolean;
  plusCodes: boolean;
  homeWork: boolean;
  gpx: boolean;
  voiceGuidance: boolean;
  rerouting: boolean;
  routeAlternatives: boolean;
  speedLimit: boolean;
  errorReporting: boolean;
};

export type RemoteConfig = {
  features: Features;
  capabilities: { weatherForecast: boolean; weatherAirQuality: boolean };
  voice: { enabledByDefault: boolean; engine: 'device' | 'cloud'; cloudModel: string; rate: number; speedWarnings: boolean };
  navigation: {
    driveAnnounceFarM: number;
    driveAnnounceNearM: number;
    walkAnnounceFarM: number;
    walkAnnounceNearM: number;
    maneuverAdvanceM: number;
    offRouteDriveM: number;
    offRouteBikeM: number;
    offRouteWalkM: number;
    offRouteMisses: number;
    offRouteMinSeconds: number;
    rerouteMinIntervalS: number;
    arrivalDriveM: number;
    arrivalWalkM: number;
  };
  map: { minZoom: number; maxZoom: number; categorySearchRadiusKm: number };
  banner: { enabled: boolean; level: 'info' | 'warning'; message: string; messageEs: string };
  defaultLanguage: 'auto' | 'en' | 'es';
};

export const DEFAULT_CONFIG: RemoteConfig = {
  capabilities: { weatherForecast: false, weatherAirQuality: false },
  features: {
    directions: true,
    meetup: true,
    measure: true,
    categories: true,
    satellite: true,
    weather: true,
    savedLists: true,
    offlineMaps: true,
    locationSharing: true,
    hazards: true,
    ferries: true,
    diveSites: true,
    emergency: true,
    seasonal: true,
    festivals: true,
    plusCodes: true,
    homeWork: true,
    gpx: true,
    voiceGuidance: true,
    rerouting: true,
    routeAlternatives: true,
    speedLimit: true,
    errorReporting: false,
  },
  voice: { enabledByDefault: true, engine: 'device', cloudModel: 'openai/gpt-4o-mini-tts-2025-12-15', rate: 1.0, speedWarnings: true },
  navigation: {
    driveAnnounceFarM: 500,
    driveAnnounceNearM: 150,
    walkAnnounceFarM: 80,
    walkAnnounceNearM: 25,
    maneuverAdvanceM: 30,
    offRouteDriveM: 50,
    offRouteBikeM: 30,
    offRouteWalkM: 20,
    offRouteMisses: 10,
    offRouteMinSeconds: 4,
    rerouteMinIntervalS: 10,
    arrivalDriveM: 20,
    arrivalWalkM: 15,
  },
  map: { minZoom: 7, maxZoom: 19, categorySearchRadiusKm: 8 },
  banner: { enabled: false, level: 'info', message: '', messageEs: '' },
  defaultLanguage: 'auto',
};
