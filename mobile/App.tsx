/**
 * Belize Map — Phase 1 (base map) + Phase 2 (search) + Phase 4 (routing)
 * MapLibre Native map pointed at our own PostGIS + Martin tile backend,
 * with a search box (Nominatim + Typesense, see src/search/), turn-by-turn
 * directions (Valhalla, see src/routing/), and tap-to-view place details
 * for both search results and POIs rendered directly on the map (see
 * src/places/).
 *
 * Coverage: all four backend services (tiles, geocoding, POI search,
 * routing) were built from the full-country OSM extract, not just the
 * Belize City/Ambergris Caye pilot bboxes — confirmed working nationwide
 * (Belmopan, Corozal, Punta Gorda) — so the whole of Belize is already
 * usable, not just the two areas we happened to test most during Phases 1-4.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Linking, PermissionsAndroid, Platform, Share, Pressable, StatusBar, StyleSheet, Text, View, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Map,
  Camera,
  Marker,
  GeoJSONSource,
  Layer,
  NativeUserLocation,
  useCurrentPosition,
  type CameraRef,
  type LngLatBounds,
  type MapRef,
  type PressEvent,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import basicStyle from './src/styles/basic.json';
import basicDarkStyle from './src/styles/basic-dark.json';
import hybridStyle from './src/styles/hybrid.json';
import SearchBox from './src/search/SearchBox';
import { reverseGeocode, searchNearbyForMap, type SearchResult } from './src/search/api';
import { fetchRoute, type Costing, type RouteResult } from './src/routing/api';
import {
  isSavedLocation, listSavedDirections, makeSavedDirections, removeSavedDirections, toggleSavedDirections,
  type SavedDirections,
} from './src/routing/savedDirections';
import { useRoutePreview } from './src/routing/useRoutePreview';
import { formatBelizeArrivalTime } from './src/routing/arrivalTime';
import { useReduceMotion } from './src/theme/useReduceMotion';
import RouteMapLayers from './src/routing/RouteMapLayers';
import RoutePanel, { ALTERNATIVES_ROW_HEIGHT, PEEK_HEIGHT as ROUTE_PANEL_PEEK_HEIGHT } from './src/routing/RoutePanel';
import DirectionsSearchPanel, {
  PANEL_HEIGHT as DIRECTIONS_PANEL_HEIGHT,
  PANEL_TOP as DIRECTIONS_PANEL_TOP,
} from './src/routing/DirectionsSearchPanel';
import MapPointPicker from './src/routing/MapPointPicker';
import { useMapPointPicker } from './src/routing/useMapPointPicker';
import NavigationBar from './src/routing/NavigationBar';
import { useLiveActivity } from './src/routing/useLiveActivity';
import PlaceCard, { type TravelPreview } from './src/places/PlaceCard';
import SavedPlacesPanel from './src/places/SavedPlacesPanel';
import Icon from './src/ui/Icon';
import { surfaces } from './src/ui/surfaces';
import MapButton from './src/map/MapButton';
import MapScale, { type MapScaleRef } from './src/map/MapScale';
import { useMapZoom } from './src/map/useMapZoom';
import { locationFixLifetimeMs } from './src/map/locationFix';
import AttributionFooter from './src/attribution/AttributionFooter';
import CategoryLayer from './src/categories/CategoryLayer';
import CategoryBar from './src/categories/CategoryBar';
import CategoryResultsSheet from './src/categories/CategoryResultsSheet';
import { categoryLabel, haversineKm, type NearbyResult } from './src/categories/categories';
import MeetupPanel, { PARTICIPANT_COLORS } from './src/meetup/MeetupPanel';
import MeetupResultsSheet from './src/meetup/MeetupResultsSheet';
import type { MeetupCandidate } from './src/meetup/api';
import { useMeetup } from './src/meetup/useMeetup';
import SharingPanel from './src/sharing/SharingPanel';
import { useSharing } from './src/sharing/useSharing';
import { formatDistance } from './src/units/units';
import { freshness } from './src/sharing/freshness';
import MeasureBar from './src/measure/MeasureBar';
import { toClosedRing } from './src/measure/geometry';
import { useMeasure } from './src/measure/useMeasure';
import OfflineMapsPanel from './src/offline/OfflineMapsPanel';
import { useOfflineMaps } from './src/offline/useOfflineMaps';
import { useMapAvailability } from './src/offline/useMapAvailability';
import { useMapLaunchMetric } from './src/diagnostics/useMapLaunchMetric';
import ListsManagerPanel from './src/lists/ListsManagerPanel';
import ListViewSheet from './src/lists/ListViewSheet';
import type { ListPlace } from './src/lists/api';
import { useLists } from './src/lists/useLists';
import WeatherWidget, { WeatherButton } from './src/weather/WeatherWidget';
import { useWeather } from './src/weather/useWeather';
import {
  addFavorite,
  addRecentSearch,
  clearRecentSearches,
  getFavorites,
  getRecentSearches,
  removeFavorite,
  removeRecentSearch,
  updateFavoriteDetails,
  type SavedPlace,
} from './src/places/favorites';
import AlongRouteSheet from './src/routing/AlongRouteSheet';
import type { AlongRouteResult } from './src/routing/searchAlongRoute';
import { useAlongRoute } from './src/routing/useAlongRoute';
import ReportHazardSheet from './src/hazards/ReportHazardSheet';
import HazardInfoCard from './src/hazards/HazardInfoCard';
import { useHazards } from './src/hazards/useHazards';
import HazardLayer from './src/hazards/HazardLayer';
import { useCoordinatedModal } from './src/modals/useModalCoordinator';
import { useSpotlight } from './src/spotlight/useSpotlight';
import ReportCorrectionSheet from './src/poi-corrections/ReportCorrectionSheet';
import { usePOICorrection } from './src/poi-corrections/usePOICorrection';
import FerryPanel from './src/ferries/FerryPanel';
import { useFerries } from './src/ferries/useFerries';
import DiveSitesPanel from './src/dive-sites/DiveSitesPanel';
import type { DiveSite } from './src/dive-sites/api';
import { useDiveSites } from './src/dive-sites/useDiveSites';
import BorderCrossingInfoCard from './src/border-crossings/BorderCrossingInfoCard';
import type { BorderCrossing } from './src/border-crossings/api';
import { useBorderCrossings } from './src/border-crossings/useBorderCrossings';
import SeasonalHighlightsPanel from './src/seasonal/SeasonalHighlightsPanel';
import { clearParkedSpot, isOnBelizeLand, loadParkedSpot, parkedAge, saveParkedSpot, type ParkedSpot } from './src/parking/parking';
import { useUnits } from './src/units/UnitsContext';
import OnboardingOverlay from './src/onboarding/OnboardingOverlay';
import { hasSeenOnboarding, markOnboardingSeen } from './src/onboarding/onboardingState';
import EmergencyPanel from './src/emergency/EmergencyPanel';
import { useEmergency } from './src/emergency/useEmergency';
import { useSeasonalHighlights } from './src/seasonal/useSeasonalHighlights';
import ProfilePanel from './src/profile/ProfilePanel';
import { useProfile } from './src/profile/useProfile';
import { updateWidgetData } from './src/widget/api';
import { weatherCodeInfo, weatherSystemSymbol } from './src/weather/weatherCodes';
import MoreMenu, { type MoreMenuItem } from './src/menu/MoreMenu';
import MapStylePanel from './src/menu/MapStylePanel';
import { useMoreMenu } from './src/menu/useMoreMenu';
import { PRIVACY_POLICY_URL, SUPPORT_URL, TERMS_OF_SERVICE_URL } from './src/legal/api';
import ErrorLogPanel from './src/errors/ErrorLogPanel';
import { logError } from './src/errors/logger';
import { useErrorLog } from './src/errors/useErrorLog';
import { useTheme } from './src/theme/ThemeContext';
import { formatTemp } from './src/weather/api';
import { useI18n } from './src/i18n/I18nContext';
import { parseGpx, toGpx } from './src/gpx/gpx';
import { setErrorReportingEnabled } from './src/errors/remoteReporter';
import { useHomeWork } from './src/places/homeWork';
import { useDeepLinks } from './src/links/useDeepLinks';
import { useAndroidShortcuts } from './src/links/useAndroidShortcuts';
import { requirePreciseLocation } from './src/routing/androidNavNotification';
import { useNavigationSession } from './src/routing/useNavigationSession';
import { languageTag } from './src/voice/speech';
import { setSearchReference } from './src/search/searchReference';
import OverlayHost from './src/overlay/OverlayHost';
import { dismissTopOverlay } from './src/overlay/overlayStore';
import { FREE_WEATHER_AVAILABLE, withBackendHost } from './src/config';
import { requestPinWidget } from './src/widget/api';
import { useRemoteConfig } from './src/remoteConfig/RemoteConfigContext';
import RemoteBanner from './src/banner/RemoteBanner';
import { translate } from './src/i18n/translate';

// Belize City — the app's initial view. The user can pan/search anywhere in
// the country from here; see the coverage note above.
const BELIZE_CITY: [number, number] = [-88.19, 17.4995];
const INITIAL_ZOOM = 13;

// Zoom 7 gives the country and reef room on a phone. The styles add regional
// coastline and labels there because the detailed tiles cover Belize.
// Keep panning and location checks within the existing detailed coverage.
// [west, south, east, north].
const MAX_BOUNDS: [number, number, number, number] = [-89.35, 15.75, -86.75, 18.6];

function isInMapArea(lon: number, lat: number): boolean {
  const [west, south, east, north] = MAX_BOUNDS;
  return lon >= west && lon <= east && lat >= south && lat <= north;
}

function showOutsideMapAlert() {
  Alert.alert(
    translate('Outside the Belize map area'),
    translate('Your location is outside the area covered by this map. You can still browse Belize and plan a route there.'),
  );
}

// Screen-space padding for the auto-fit-route camera move below — keeps the
// route (both endpoints included) clear of the UI actually covering the map
// at that moment. Derived directly from DirectionsSearchPanel's and
// RoutePanel's own exported height constants (not independently guessed —
// an earlier version of this padding was too small on both edges, letting
// part of the route render underneath one panel or the other) plus a small
// breathing-room buffer on each. RoutePanel is a draggable sheet — this
// only needs to clear its resting (peek) height, not its dragged-open one,
// since fitting around the fully expanded sheet would leave hardly any map
// visible at all.
const ROUTE_FIT_PADDING = {
  // Leave room above the route endpoint for its label.
  top: DIRECTIONS_PANEL_TOP + DIRECTIONS_PANEL_HEIGHT + 46,
  right: 40,
  bottom: ROUTE_PANEL_PEEK_HEIGHT + 20,
  left: 40,
};

/** [west, south, east, north] enclosing every coordinate along the route's
 * actual road geometry — not just origin/destination, since a real route
 * regularly bows out well past a straight line between the two (a detour
 * around a river, a highway that isn't direct) and a bounds fit from just
 * the two endpoints would clip it. Used to auto-fit the camera once a
 * route comes back, so the whole thing is visible without a manual pan. */
function boundsFromRouteCoordinates(coordinates: GeoJSON.Position[]): LngLatBounds {
  let west = coordinates[0][0];
  let east = coordinates[0][0];
  let south = coordinates[0][1];
  let north = coordinates[0][1];
  for (const [lon, lat] of coordinates) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return [west, south, east, north];
}

/** Turns a tapped "poi-circles" vector-tile feature into a SearchResult-
 * shaped place, so it can flow through the same PlaceCard/Directions path
 * as a search result. Point geometry only — that's all this layer renders. */
function placeFromFeature(feature: GeoJSON.Feature): SearchResult | null {
  if (feature.geometry.type !== 'Point') return null;
  const [lon, lat] = feature.geometry.coordinates as [number, number];
  const props = feature.properties ?? {};
  const category = props.amenity || props.shop || props.tourism || 'place';
  return {
    id: `poi-${props.osm_id ?? `${lon},${lat}`}`,
    name: props.name || String(category).replace(/_/g, ' '),
    subtitle: String(category).replace(/_/g, ' '),
    category: String(category),
    osmRef: props.osm_id ? `node/${props.osm_id}` : undefined,
    lat,
    lon,
    kind: 'poi',
  };
}

// Public-origin rewrite for production builds (a no-op in dev) — see src/config.ts.
const STYLES = {
  basic: withBackendHost(basicStyle),
  dark: withBackendHost(basicDarkStyle),
  hybrid: withBackendHost(hybridStyle),
};

function App(): React.JSX.Element {
  const { t, lang, preference: languagePreference, cyclePreference: cycleLanguage } = useI18n();
  const { units, toggleUnits } = useUnits();
  const remoteConfig = useRemoteConfig();
  const { features } = remoteConfig;
  useEffect(() => {
    setErrorReportingEnabled(features.errorReporting);
  }, [features.errorReporting]);
  const MIN_ZOOM = remoteConfig.map.minZoom;
  const MAX_ZOOM = remoteConfig.map.maxZoom;
  // Android draws edge-to-edge under the gesture/nav bar (targetSdk 36), so
  // bottom-anchored controls need to lift by its height. iOS's layout was
  // tuned without this and is left untouched (offset 0).
  const insets = useSafeAreaInsets();
  const bottomInset = Platform.OS === 'android' ? insets.bottom : 0;
  const { colors, scheme } = useTheme();
  const cameraRef = useRef<CameraRef>(null);
  const mapRef = useRef<MapRef>(null);
  const scaleRef = useRef<MapScaleRef>(null);
  const recordMapLaunch = useMapLaunchMetric(mapRef);
  const reduceMotion = useReduceMotion();
  const zoomControls = useMapZoom(cameraRef, mapRef, INITIAL_ZOOM, MIN_ZOOM, MAX_ZOOM, reduceMotion);

  // These are quick, dismissable utility overlays (unlike Directions/Meet
  // Up/Measure's full "modes") — sharing this one helper keeps them from
  // ever rendering on top of each other or the plain search box, which
  // they'd otherwise do since each has its own independent button.
  // Defined early (before any of the panel hooks below, several of which
  // take it as a constructor argument) — safe to reference those hooks'
  // own close() methods here regardless, since this function's *body*
  // only actually runs later, by which point every hook below has
  // already been called during this same render.
  const closeUtilityPanels = () => {
    hazards.closeReport();
    sharing.close();
    offlineMaps.close();
    lists.closeManager();
    weatherFeature.close();
    ferries.close();
    diveSites.close();
    seasonal.close();
    emergency.close();
    profile.close();
    moreMenu.close();
    mapStyleMenu.close();
    savedPlacesMenu.close();
    errorLog.close();
  };

  const [selectedPlace, setSelectedPlace] = useState<SearchResult | null>(null);
  const [fullPlaceId, setFullPlaceId] = useState<string | null>(null);
  const [placePeekHeight, setPlacePeekHeight] = useState(0);
  const fullPlaceVisible = !!selectedPlace && fullPlaceId === selectedPlace.id;
  const pinLookup = useRef<AbortController | null>(null);
  const mapTapSequence = useRef(0);

  useEffect(() => () => pinLookup.current?.abort(), []);
  useEffect(() => {
    setFullPlaceId(id => selectedPlace?.id === id ? id : null);
  }, [selectedPlace?.id]);

  // --- Basemap toggle (satellite/hybrid) ---
  // Swaps the whole mapStyle object rather than toggling individual layers'
  // visibility — MapLibre Native reloads sources/layers on a style change
  // but keeps the current camera position, so this is simpler than managing
  // per-layer visibility state ourselves for the same result.
  const [satelliteSelected, setSatelliteSelected] = useState(false);
  const showSatellite = features.satellite && satelliteSelected;

  // --- Favorites + recent searches ---
  // Persisted locally (see src/places/favorites.ts) — loaded once on mount,
  // then kept in sync here so SearchBox's shortcut list and PlaceCard's ★
  // button always reflect the same state without each reading storage
  // independently.
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const favorites = useMemo(() => savedPlaces.map(({ place }) => place), [savedPlaces]);
  const [recentSearches, setRecentSearches] = useState<SearchResult[]>([]);
  const [savedDirections, setSavedDirections] = useState<SavedDirections[]>([]);

  useEffect(() => {
    getFavorites().then(setSavedPlaces);
    getRecentSearches().then(setRecentSearches);
    let mounted = true;
    void listSavedDirections().then(items => { if (mounted) setSavedDirections(items); }).catch(error => logError('directions:saved-load', error));
    return () => { mounted = false; };
  }, []);

  // --- Border-crossing info cards (2026-09-11) ---
  // Per docs/research/12-ferry-dive-site-data-sourcing.md's same "curated,
  // not live" pattern as ferries/dive sites — only ever 2 of these
  // (fixed, real-world locations), so they're just always-visible map
  // markers rather than needing their own toggle button/panel; fetched
  // once on mount like favorites/recentSearches above.
  const borderCrossings = useBorderCrossings();

  const handleBorderCrossingDirections = (crossing: BorderCrossing) => {
    borderCrossings.select(null);
    startDirectionsTo({
      id: `border-${crossing.id}`,
      name: crossing.name,
      subtitle: crossing.countries.join(' / '),
      lat: crossing.lat,
      lon: crossing.lon,
      kind: 'poi',
    });
  };

  // useCallback'd — a stable identity so useSpotlight's selection-listener
  // effect (which takes this as a parameter, not a local closure) doesn't
  // need to resubscribe on every render just because this got a new
  // reference; setRecentSearches is itself stable and addRecentSearch is a
  // module-level import, so an empty deps array is safe here.
  const recordRecentSearch = useCallback((place: SearchResult) => {
    addRecentSearch(place).then(setRecentSearches);
  }, []);

  // --- iOS Spotlight search integration ---
  useSpotlight(favorites, recentSearches, setSelectedPlace, recordRecentSearch, cameraRef);

  const isSelectedPlaceFavorite = !!selectedPlace && favorites.some(f => f.id === selectedPlace.id);

  const handleToggleFavorite = async () => {
    if (!selectedPlace) return;
    try {
      setSavedPlaces(await (isSelectedPlaceFavorite ? removeFavorite(selectedPlace.id) : addFavorite(selectedPlace)));
    } catch {
      Alert.alert(t('Could not update saved places'), t('Please try again.'));
    }
  };

  // --- Location state ---
  // Deferred until the user actually taps "locate me", so we don't prompt
  // for location permission before it's needed.
  const [locationEnabled, setLocationEnabled] = useState(false);
  // iOS prompts by itself the first time location is used (Info.plist purpose
  // string). Android does not — MapLibre's hook just silently gets nothing —
  // so ask for the runtime permission ourselves the first time anything turns
  // location on, and only start tracking once it's granted.
  const [locationPermitted, setLocationPermitted] = useState(Platform.OS !== 'android');
  useEffect(() => {
    if (!locationEnabled || locationPermitted) return;
    let cancelled = false;
    PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
    ]).then(results => {
      if (cancelled) return;
      const granted =
        results[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] === 'granted' ||
        results[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION] === 'granted';
      if (granted) {
        setLocationPermitted(true);
      } else {
        setLocationEnabled(false);
        Alert.alert(translate('Location is off'), translate('Allow location access in Settings to see your position and use directions from here.'));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [locationEnabled, locationPermitted]);
  const currentPosition = useCurrentPosition({ enabled: locationEnabled && locationPermitted });
  const [flyToLocationPending, setFlyToLocationPending] = useState(false);
  const [locationCentered, setLocationCentered] = useState(false);

  useEffect(() => {
    if (!flyToLocationPending || !currentPosition) return;
    const { longitude, latitude } = currentPosition.coords;
    setFlyToLocationPending(false);
    if (!isInMapArea(longitude, latitude)) {
      showOutsideMapAlert();
      return;
    }
    setSelectedPlace(null);
    setLocationCentered(true);
    cameraRef.current?.flyTo({ center: [longitude, latitude], zoom: 15, duration: reduceMotion ? 0 : 450 });
  }, [flyToLocationPending, currentPosition, reduceMotion]);

  const handleLocateMe = () => {
    if (!locationEnabled) setLocationEnabled(true);
    setFlyToLocationPending(true);
  };

  // --- Live location sharing (see sharing/README.md) ---
  const sharing = useSharing(locationEnabled, setLocationEnabled, currentPosition, closeUtilityPanels);

  // --- Routing state ---
  // origin/destination carry a display name (not just LatLon) so
  // DirectionsSearchPanel's two fields have something to show — a search
  // selection has a real name; a map tap gets a generic placeholder one
  // (see handleMapPress). fetchRoute below only reads .lat/.lon off these,
  // same as it always did.
  const [routingActive, setRoutingActive] = useState(false);
  const [origin, setOrigin] = useState<SearchResult | null>(null);
  const [destination, setDestination] = useState<SearchResult | null>(null);
  // Which field the next map tap (handleMapPress) or "use current location"
  // shortcut should fill — tracks whichever field the user last focused in
  // DirectionsSearchPanel, defaulting to origin whenever routing mode starts.
  const [activeRouteField, setActiveRouteField] = useState<'origin' | 'destination'>('origin');
  const [previewSuspended, setPreviewSuspended] = useState(false);


  // --- "Select on map" (Naver/Kakao's 지도에서 선택) ---
  // A pin fixed at the exact screen center; the map pans underneath it
  // (native gesture, untouched) and whatever's at rest under the pin gets
  // reverse-geocoded — see src/routing/MapPointPicker.tsx's own header
  // comment for why this is a distinct interaction from a plain map tap.
  const mapPicker = useMapPointPicker(mapRef);
  const pickingMapPointFor = mapPicker.field;

  const handleConfirmMapPick = () => {
    const picked = mapPicker.confirm();
    if (!picked) return;
    if (picked.field === 'origin') handleSelectOrigin(picked.place);
    else handleSelectDestination(picked.place);
  };

  // A short debounce here (same idea, same duration as SearchBox's own
  // search debounce) coalesces a flurry of small pans into one lookup
  // rather than firing a reverse-geocode request after every single one.
  const handleRegionDidChange = (e: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    zoomControls.onRegionChanged(e.nativeEvent);
    const { center, zoom, pitch } = e.nativeEvent;
    scaleRef.current?.update(zoom, center[1], pitch);
    weatherFeature.onMapSettled(center, zoom);
    if (e.nativeEvent.userInteraction) setLocationCentered(false);
    hazards.notifyRegionChanged();
    offlineMaps.updateEstimate();
    offlineMaps.updateCoverage(e.nativeEvent.center, e.nativeEvent.zoom);
    setSearchReference({ lat: e.nativeEvent.center[1], lon: e.nativeEvent.center[0] });

    mapPicker.onSettle(center);
  };

  const [costing, setCosting] = useState<Costing>('auto');
  // Belize-specific "prefer paved roads" toggle — see src/routing/api.ts's
  // RouteOptions doc comment for the full reasoning and the live-Valhalla
  // verification. Only meaningful (and only ever sent) for `auto`; reset
  // to off on a costing switch away from `auto` so it can't silently apply
  // to a walk/bike route where an unpaved path isn't a defect at all.
  const [preferPaved, setPreferPaved] = useState(false);
  // All route options (best first) and which one is selected; `route` is the selected one and
  // is what navigation, GPX, speed limits and search-along-route all use. Anything that
  // replaces the route (rerouting, clearing) goes through setRoute, which keeps one option.
  const [routeOptions, setRouteOptions] = useState<RouteResult[]>([]);
  const [routeIndex, setRouteIndex] = useState(0);
  const [measuredRoutePeek, setMeasuredRoutePeek] = useState(0);
  const route: RouteResult | null = routeOptions[routeIndex] ?? null;
  const setRoute = useCallback((next: RouteResult | null) => {
    setRouteOptions(next ? [next] : []);
    setRouteIndex(0);
  }, []);
  const fitRoutePreview = useCallback((selected: RouteResult, optionCount: number, measuredPeek = 0) => {
    if (!selected.geometry.coordinates.length) return;
    cameraRef.current?.fitBounds(boundsFromRouteCoordinates(selected.geometry.coordinates), {
      padding: {
        ...ROUTE_FIT_PADDING,
        bottom: Math.max(measuredPeek + 20, ROUTE_FIT_PADDING.bottom + (optionCount > 1 ? ALTERNATIVES_ROW_HEIGHT : 0))
          + (Platform.OS === 'ios' ? insets.bottom : 0),
      },
      duration: reduceMotion ? 0 : 450,
    });
  }, [insets.bottom, reduceMotion]);
  const applyRoutePreview = useCallback((results: RouteResult[]) => {
    setRouteOptions(results);
    setRouteIndex(0);
    if (results[0]) fitRoutePreview(results[0], results.length);
  }, [fitRoutePreview]);

  const selectAlternative = (index: number) => {
    const selected = routeOptions[index];
    if (!selected || index === routeIndex) return;
    setRouteIndex(index);
    fitRoutePreview(selected, routeOptions.length, measuredRoutePeek);
  };

  // --- Search along route ---
  // Per docs/research/10-remaining-feature-gaps.md: no new backend, just
  // src/routing/searchAlongRoute.ts sampling the existing route geometry
  // and reusing src/search/api.ts's searchNearby per sample.
  const alongRoute = useAlongRoute(route);

  const handleSelectAlongRouteResult = (result: AlongRouteResult) => {
    // Replaces the destination and lets the existing route-fetch effect
    // reroute — this app doesn't support multi-stop routes, so "search
    // along the way, then reroute to stop there" is the natural fit rather
    // than inserting a waypoint into the existing leg.
    alongRoute.close();
    setDestination(result);
    recordRecentSearch(result);
  };

  // --- Live turn-by-turn navigation (see src/routing/useNavigationSession.ts) ---
  const navigation = useNavigationSession({
    route,
    setRoute,
    destination,
    preferPaved,
    currentPosition,
    costing,
    lang,
    config: remoteConfig,
    locationEnabled,
    setLocationEnabled,
    cameraRef,
    reduceMotion,
  });
  const {
    active: navigationActive,
    arrived: navigationArrived,
    guidanceStatus,
    summary: tripSummaryStats,
    upcoming: upcomingManeuver,
    remainingTrip,
    arrivalTime,
    rerouting,
    rerouteCount,
    speedMph: navigationSpeedMph,
    speedLimitMph,
    voice,
  } = navigation;
  // Starting turn-by-turn suspends preview requests and keeps the chosen route.
  useEffect(() => setPreviewSuspended(false), [origin, destination, costing, preferPaved]);
  const { loading: routeLoading, error: routeError, cancel: cancelRoutePreview, retry: retryRoutePreview } = useRoutePreview({
    origin, destination, costing, preferPaved, language: languageTag(lang),
    alternatives: features.routeAlternatives,
    enabled: routingActive && !navigationActive && !previewSuspended,
    onRoutes: applyRoutePreview,
  });
  // A reroute replaces the route under any open search-along-route results.
  useEffect(() => {
    if (rerouteCount > 0) alongRoute.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rerouteCount]);

  // --- GPX share/import (see src/gpx/gpx.ts) ---
  const shareGpx = (name: string, coordinates: [number, number][]) => {
    if (coordinates.length < 2) return;
    Share.share({ title: name, message: toGpx(name, coordinates) }).catch(e => logError('gpx:share', e));
  };
  const importGpxText = (text: string) => {
    const parsed = parseGpx(text);
    if (!parsed || parsed.coordinates.length < 2) {
      Alert.alert(translate("That doesn't look like a GPX track"), translate('Paste the full text of a .gpx file that contains a track or route.'));
      return;
    }
    measure.setTrack(parsed.coordinates.map(([lon, lat]) => ({ lat, lon })));
    cameraRef.current?.fitBounds(boundsFromRouteCoordinates(parsed.coordinates), { padding: ROUTE_FIT_PADDING, duration: reduceMotion ? 0 : 450 });
  };

  const handleStartNavigation = async () => {
    if (!await requirePreciseLocation()) {
      Alert.alert(t('Precise location needed'), t('Enable precise location in Settings to start navigation.'), [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Settings'), onPress: () => { void Linking.openSettings(); } },
      ]);
      return;
    }
    setLocationPermitted(true);
    cancelRoutePreview();
    setPreviewSuspended(true);
    navigation.start();
  };
  const handleEndNavigation = navigation.end;

  // --- Place card travel-time preview ---
  // Kakao/Naver show "X min away" the moment you open a place card. We can
  // only do that once the user has enabled location at least once — no
  // silent fallback to a fixed point, since that would misrepresent an
  // actual live estimate.
  const [estimate, setEstimate] = useState<{ place: SearchResult; preview: TravelPreview } | null>(null);
  const [travelOrigin, setTravelOrigin] = useState<{ lat: number; lon: number } | null>(null);
  const previewLat = currentPosition?.coords.latitude;
  const previewLon = currentPosition?.coords.longitude;
  const canEstimateTravel = features.directions && !routingActive && previewLat != null && previewLon != null &&
    isInMapArea(previewLon, previewLat);
  const travelPreview: TravelPreview = !canEstimateTravel || !selectedPlace
    ? { status: 'unavailable' }
    : estimate?.place === selectedPlace ? estimate.preview : { status: 'loading' };
  useEffect(() => {
    if (!selectedPlace || !canEstimateTravel || previewLat == null || previewLon == null) {
      setTravelOrigin(null);
      return;
    }
    const position = { lat: previewLat, lon: previewLon };
    // GPS jitter and small moves need no new route preview.
    setTravelOrigin(previous => previous && haversineKm(previous, position) < 0.5 ? previous : position);
  }, [selectedPlace, canEstimateTravel, previewLat, previewLon]);

  useEffect(() => {
    if (!selectedPlace || !travelOrigin || !canEstimateTravel) return;
    const controller = new AbortController();
    fetchRoute(
      travelOrigin,
      selectedPlace,
      'auto',
      { signal: controller.signal },
    )
      .then(r => {
        if (!controller.signal.aborted) {
          setEstimate({ place: selectedPlace, preview: { status: 'ready', distanceKm: r.distanceKm, durationMin: r.durationMin } });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setEstimate({ place: selectedPlace, preview: { status: 'error' } });
      });
    return () => controller.abort();
  }, [selectedPlace, travelOrigin, canEstimateTravel]);

  // --- Category browsing (Kakao/Naver-style quick-filter chips) ---
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [categoryResults, setCategoryResults] = useState<NearbyResult[]>([]);
  const [categoryDownloaded, setCategoryDownloaded] = useState(false);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const categoryRequest = useRef<AbortController | null>(null);
  useEffect(() => () => categoryRequest.current?.abort(), []);

  const loadCategoryResults = async (key: string) => {
    categoryRequest.current?.abort();
    const controller = new AbortController();
    categoryRequest.current = controller;
    setActiveCategory(key);
    setCategorySheetOpen(true);
    setSelectedPlace(null);
    setCategoryResults([]);
    setCategoryDownloaded(false);
    setCategoryLoading(true);
    setCategoryError(null);
    try {
      const center = await mapRef.current?.getCenter();
      if (controller.signal.aborted) return;
      if (!center) throw new Error('no map center');
      const [lon, lat] = center;
      const reference = { lat, lon };
      const showResults = (places: SearchResult[], downloaded: boolean) => {
        if (controller.signal.aborted) return;
        setCategoryResults(places.map(place => ({ ...place, distanceKm: haversineKm(reference, place) })));
        setCategoryDownloaded(downloaded);
      };
      const result = await searchNearbyForMap(key, reference, remoteConfig.map.categorySearchRadiusKm, {
        signal: controller.signal,
        onDownloaded: places => showResults(places, true),
      });
      showResults(result.places, result.downloaded);
    } catch (error) {
      if (!controller.signal.aborted) {
        logError('category:nearby', error, { category: key });
        setCategoryError(translate('Could not load nearby places.'));
      }
    } finally {
      if (!controller.signal.aborted) setCategoryLoading(false);
    }
  };

  const handleSelectCategory = (key: string) => {
    if (activeCategory === key) closeCategoryBrowsing();
    else void loadCategoryResults(key);
  };

  const refreshCategory = () => {
    if (activeCategory) void loadCategoryResults(activeCategory);
  };

  const handleSelectCategoryResult = (result: NearbyResult) => {
    setCategorySheetOpen(false);
    setSelectedPlace(result);
    recordRecentSearch(result);
    cameraRef.current?.flyTo({ center: [result.lon, result.lat], zoom: 17, duration: reduceMotion ? 0 : 450 });
  };

  const closeCategoryBrowsing = () => {
    categoryRequest.current?.abort();
    categoryRequest.current = null;
    setCategoryLoading(false);
    setActiveCategory(null);
    setCategorySheetOpen(false);
    setCategoryResults([]);
    setCategoryDownloaded(false);
    setCategoryError(null);
  };

  // --- Fair meeting-point calculator ---
  const meetup = useMeetup(locationEnabled, setLocationEnabled, currentPosition, recordRecentSearch);

  const toggleMeetup = () => {
    if (meetup.active) {
      meetup.reset();
    } else {
      meetup.activate();
      closeCategoryBrowsing();
      if (routingActive) toggleRouting(); // mutually exclusive top-level modes
      if (measure.active) toggleMeasure();
      setSelectedPlace(null); // a stale card from earlier browsing shouldn't linger over this
    }
  };

  const handleSelectMeetupCandidate = (candidate: MeetupCandidate) => {
    // Picking a result ends meetup mode — the natural next step is the
    // place's own card (Directions from here, etc.), not more comparing.
    meetup.reset();
    setSelectedPlace(candidate.place);
    cameraRef.current?.flyTo({ center: [candidate.place.lon, candidate.place.lat], zoom: 16, duration: reduceMotion ? 0 : 500 });
  };

  // --- Distance/area measurement tool ---
  // Confirmed against live Kakao Map research (see src/measure/geometry.ts's
  // header comment): their mobile app only has distance (tap points,
  // cumulative straight-line total, an X to end/clear) — area/radius are
  // PC-only there. Built here anyway per the original request, following
  // the same tap-to-place interaction for both modes since there's no
  // mobile reference for area to diverge from.
  const measure = useMeasure();

  const toggleMeasure = () => {
    if (measure.active) {
      measure.deactivate();
    } else {
      measure.activate();
      closeCategoryBrowsing();
      if (routingActive) toggleRouting(); // mutually exclusive top-level modes
      if (meetup.active) toggleMeetup();
    }
  };

  // --- Offline maps (Phase 5) ---
  // See src/offline/api.ts's header comment for why this is just a thin
  // download-management UI over MapLibre Native's own built-in offline
  // pack system, not custom online/offline-switching logic — once a pack
  // covers the current view, the native SDK serves from it automatically
  // whenever a live tile request fails.
  const mapAvailability = useMapAvailability();
  const offlineMaps = useOfflineMaps(mapRef, closeUtilityPanels, showSatellite, MIN_ZOOM, INITIAL_ZOOM, mapAvailability.unavailable);

  // --- Shareable saved-place lists (Naver's Dec 2022 favorites-folder upgrade) ---
  // Additive on top of the existing flat favorites (favorites.ts) — a list
  // is a named, shareable subset of your favorites, not a replacement for
  // the ★ flow. Same short-code backend as location sharing (sharing/),
  // different resource (src/lists/api.ts).
  const lists = useLists(favorites, closeUtilityPanels);

  const handleSelectListPlace = (place: ListPlace) => {
    lists.closeViewSheet();
    setSelectedPlace({ ...place, kind: 'poi' });
    cameraRef.current?.flyTo({ center: [place.lon, place.lat], zoom: 16, duration: reduceMotion ? 0 : 500 });
  };

  // --- Weather (low-effort polish, not a functional gap — see
  // docs/research/09-kakao-naver-feature-audit.md) ---
  const weatherEnabled = features.weather && (FREE_WEATHER_AVAILABLE || remoteConfig.capabilities.weatherForecast);
  const weatherFeature = useWeather(BELIZE_CITY, closeUtilityPanels, {
    initialZoom: INITIAL_ZOOM,
    enabled: weatherEnabled,
    allowAirQuality: FREE_WEATHER_AVAILABLE || remoteConfig.capabilities.weatherAirQuality,
    browsing: !routingActive && !navigationActive && !meetup.active && !measure.active,
  });

  // --- iOS home screen widget (2026-09-11) ---
  // One-way mirror into a shared App Group store — see src/widget/api.ts's
  // header comment. Pushes a fresh copy whenever weather/tempUnit/
  // favorites change, same "just keep it in sync" approach as the
  // Spotlight indexing effect above.
  const widgetWeather = weatherFeature.widgetWeather;
  useEffect(() => {
    const info = widgetWeather ? weatherCodeInfo(widgetWeather.weatherCode) : null;
    updateWidgetData({
      weatherSymbol: info ? weatherSystemSymbol(info.icon) : undefined,
      weatherLabel: info?.label,
      tempDisplay: widgetWeather
        ? formatTemp(widgetWeather.tempC, weatherFeature.tempUnit)
        : undefined,
      favorites: favorites.slice(0, 3).map(f => ({ name: f.name, subtitle: f.subtitle })),
    });
  }, [widgetWeather, weatherFeature.tempUnit, favorites]);

  // --- Crowdsourced road hazard reporting (Waze's core idea) ---
  const hazards = useHazards(mapRef, currentPosition, closeUtilityPanels);

  // --- "More" menu (2026-09-11) ---
  // Consolidates what used to be seven separate floating buttons (weather,
  // saved lists, offline maps, live-location sharing, road hazards, ferry
  // schedules, dive sites) into one — see src/menu/MoreMenu.tsx's header
  // comment for why (real Kakao/Naver screenshots both keep the map's
  // right edge to 3-4 buttons, never seven-plus). Each row below just
  // calls the same toggle*() function its old standalone button used to.
  const moreMenu = useMoreMenu(closeUtilityPanels);
  const mapStyleMenu = useMoreMenu(closeUtilityPanels);
  const savedPlacesMenu = useMoreMenu(closeUtilityPanels);

  // --- Error log (2026-09-11) ---
  // Reached from the More menu — see src/errors/useErrorLog.ts /
  // logger.ts's header comments for why this exists and why it's its own
  // hook now.
  const errorLog = useErrorLog(closeUtilityPanels);

  // --- Ferry/water-taxi schedules (2026-09-11) ---
  // Per docs/research/12-ferry-dive-site-data-sourcing.md: no API/feed
  // exists anywhere for this — sharing/data/ferry_routes.json is curated,
  // hand-maintained content, fetched once per app session and cached in
  // state rather than re-fetched on every open (it changes on a
  // months-long cadence, not per-use).
  const ferries = useFerries(closeUtilityPanels);

  // --- Dive sites (2026-09-11) ---
  // Same "no structured source exists, this is curated" situation as
  // ferries above — see the same research doc. One toggle controls both
  // the map markers and the list sheet together (unlike hazards, there's
  // no independent live layer here worth keeping open past the panel).
  const diveSites = useDiveSites(closeUtilityPanels);

  const handleDiveSiteDirections = (site: DiveSite) => {
    diveSites.close();
    startDirectionsTo({
      id: `dive-${site.id}`,
      name: site.name,
      subtitle: site.reserve,
      lat: site.lat,
      lon: site.lon,
      kind: 'poi',
    });
  };

  // --- Seasonal highlights (2026-09-14) ---
  // Belize's analog of Kakao Map's own seasonal cherry-blossom layer (see
  // docs/research/13-belize-seasonal-highlights-sourcing.md) — same
  // "curated, no live feed exists" situation as ferries/dive sites above.
  const seasonal = useSeasonalHighlights(closeUtilityPanels);
  const emergency = useEmergency(closeUtilityPanels);

  // --- Navigation camera: follow / overview / recenter (Kakao and Naver both have a Recenter button
  // and an auto-return to the car after a few idle seconds) ---
  const [navFollowing, setNavFollowing] = useState(true);
  const [navOverview, setNavOverview] = useState(false);
  const hasNavigationFix = guidanceStatus !== 'waiting';
  const followNavigationFix = navigationActive && hasNavigationFix && navFollowing;
  const handleRegionWillChange = ({ nativeEvent }: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    mapPicker.onMove();
    // Android also marks app-triggered camera animations as interactions.
    if (navigationActive && nativeEvent.userInteraction && (Platform.OS !== 'android' || !nativeEvent.animated)) {
      setNavFollowing(false);
    }
  };
  useEffect(() => {
    // Every trip starts in follow mode.
    setNavFollowing(true);
    setNavOverview(false);
  }, [navigationActive]);
  useEffect(() => {
    // After the user pans away, return to the car on its own — except in the deliberate overview.
    if (!navigationActive || navFollowing || navOverview) return;
    const timer = setTimeout(() => setNavFollowing(true), 10000);
    return () => clearTimeout(timer);
  }, [navigationActive, navFollowing, navOverview]);
  const toggleNavOverview = () => {
    if (navFollowing && !navOverview && route) {
      setNavOverview(true);
      setNavFollowing(false);
      cameraRef.current?.fitBounds(boundsFromRouteCoordinates(route.geometry.coordinates), { padding: ROUTE_FIT_PADDING, duration: reduceMotion ? 0 : 450 });
    } else {
      setNavOverview(false);
      setNavFollowing(true);
    }
  };

  // --- "I parked here" (src/parking) ---
  const [parkedSpot, setParkedSpot] = useState<ParkedSpot | null>(null);
  useEffect(() => {
    loadParkedSpot().then(setParkedSpot);
  }, []);
  const saveParking = () => {
    moreMenu.close();
    if (!currentPosition || locationFixLifetimeMs(currentPosition.timestamp, currentPosition.coords.accuracy) <= 0) {
      Alert.alert(translate('Where are you?'), translate('Use the location button and try again.'));
      return;
    }
    const { longitude: lon, latitude: lat } = currentPosition.coords;
    if (!isInMapArea(lon, lat) || !isOnBelizeLand(lon, lat)) {
      showOutsideMapAlert();
      return;
    }
    const spot = { lat, lon, savedAt: Date.now() };
    setParkedSpot(spot);
    saveParkedSpot(spot);
    cameraRef.current?.flyTo({ center: [spot.lon, spot.lat], zoom: 17, duration: reduceMotion ? 0 : 450 });
  };
  const directionsToCar = () => {
    if (!parkedSpot) return;
    moreMenu.close();
    startDirectionsTo({ id: 'parked-car', name: translate('My parked car'), subtitle: '', lat: parkedSpot.lat, lon: parkedSpot.lon, kind: 'poi' });
  };
  const forgetParking = () => {
    moreMenu.close();
    setParkedSpot(null);
    clearParkedSpot();
  };

  // --- First-run tour (src/onboarding) ---
  const [tourVisible, setTourVisible] = useState(false);
  useEffect(() => {
    hasSeenOnboarding().then(seen => {
      if (!seen) setTourVisible(true);
    });
  }, []);
  const closeTour = () => {
    setTourVisible(false);
    markOnboardingSeen();
  };
  // Console switches: seasons and festivals are separate kinds in one feed.
  const visibleHighlights = seasonal.highlights.filter(h => (h.kind === 'festival' ? features.festivals : features.seasonal));

  // --- Profile (2026-09-15) ---
  // Sign in with Apple + a nickname/avatar, not a Naver/Kakao-style
  // account system — see docs/research/14-naver-kakao-profile-systems.md
  // and sharing/README.md's Profile section for the full reasoning.
  const profile = useProfile(closeUtilityPanels);

  const handleSelect = (result: SearchResult) => {
    setSelectedPlace(result);
    recordRecentSearch(result);
    cameraRef.current?.flyTo({ center: [result.lon, result.lat], zoom: 16, duration: reduceMotion ? 0 : 500 });
  };

  // --- DirectionsSearchPanel wiring ---
  // Each field is independently searchable/tappable now (Naver/Kakao-style),
  // not "first search picks origin, second picks destination" — see that
  // component's own header comment for why this replaced the old flow.
  const handleSelectOrigin = (result: SearchResult) => {
    setOrigin(result);
    recordRecentSearch(result);
    if (!destination) setActiveRouteField('destination'); // advance to the other empty field
  };

  const handleSelectDestination = (result: SearchResult) => {
    setDestination(result);
    recordRecentSearch(result);
    if (!origin) setActiveRouteField('origin');
  };

  const handleClearOrigin = () => {
    setOrigin(null);
    setActiveRouteField('origin');
  };

  const handleClearDestination = () => {
    setDestination(null);
    setActiveRouteField('destination');
  };

  const handleSwapRoutePoints = () => {
    setOrigin(destination);
    setDestination(origin);
  };

  const handleUseCurrentLocationAsOrigin = () => {
    if (!locationEnabled) setLocationEnabled(true);
    if (!currentPosition) return; // permission/fix not ready yet — nothing to fill in with
    setOrigin({
      id: 'current-location',
      name: translate('My location'),
      subtitle: translate('Current position'),
      lat: currentPosition.coords.latitude,
      lon: currentPosition.coords.longitude,
      kind: 'poi',
    });
    if (!destination) setActiveRouteField('destination');
  };

  const handleMapPress = async (event: NativeSyntheticEvent<PressEvent>) => {
    // "Select on map" mode owns the map entirely while active (pan-then-
    // confirm, not tap-to-set) — a stray tap shouldn't also set a point
    // behind its back via the plain-tap path below.
    if (pickingMapPointFor) return;

    if (measure.active) {
      const [lon, lat] = event.nativeEvent.lngLat;
      measure.addPoint(lat, lon);
      return;
    }

    if (routingActive) {
      // A tap on a completed route should leave the selected endpoints in place.
      if (origin && destination) return;
      const [lon, lat] = event.nativeEvent.lngLat;
      // Fills whichever field is currently focused (see DirectionsSearchPanel's
      // onFocusField) — not always "origin first" — a tapped point has no
      // real name, unlike a search pick, so it gets a generic placeholder.
      const tapped: SearchResult = {
        id: `tapped-${lat},${lon}`,
        name: 'Dropped pin',
        subtitle: translate('Tapped on map'),
        lat,
        lon,
        kind: 'poi',
      };
      if (activeRouteField === 'origin') {
        setOrigin(tapped);
        if (!destination) setActiveRouteField('destination');
      } else {
        setDestination(tapped);
        if (!origin) setActiveRouteField('origin');
      }
      return;
    }

    if (meetup.active) {
      const [lon, lat] = event.nativeEvent.lngLat;
      meetup.selectParticipant(meetup.activeParticipantIndex, {
        id: `tapped-${lat},${lon}`,
        name: 'Dropped pin',
        subtitle: translate('Tapped on map'),
        lat,
        lon,
        kind: 'poi',
      });
      return;
    }

    // Not routing: see if the user tapped a POI dot rendered on the map
    // itself (not just a search result) — the other half of "tap a place,
    // see its details" that Kakao/Naver rely on constantly.
    pinLookup.current?.abort();
    const request = ++mapTapSequence.current;
    const rendered = await mapRef.current?.queryRenderedFeatures(event.nativeEvent.point, { layers: ['poi-circles', 'poi-labels'] }).catch(() => []);
    if (request !== mapTapSequence.current) return;
    const place = rendered && rendered.length > 0 ? placeFromFeature(rendered[0]) : null;
    setSelectedPlace(place);
    if (place) recordRecentSearch(place);
  };

  const handleMapLongPress = (event: NativeSyntheticEvent<PressEvent>) => {
    if (pickingMapPointFor || routingActive || navigationActive || meetup.active || measure.active || anyUtilityPanelOpen) return;
    const [lon, lat] = event.nativeEvent.lngLat;
    if (!isInMapArea(lon, lat)) return;
    mapTapSequence.current += 1;
    pinLookup.current?.abort();
    const controller = new AbortController();
    pinLookup.current = controller;
    const pin: SearchResult = {
      id: `pin-${lat.toFixed(6)},${lon.toFixed(6)}`,
      name: t('Dropped pin'),
      subtitle: '',
      lat,
      lon,
      kind: 'place',
    };
    setFullPlaceId(null);
    setSelectedPlace(pin);
    cameraRef.current?.easeTo({ center: [lon, lat], duration: reduceMotion ? 0 : 250 });
    void reverseGeocode(lat, lon, controller.signal).then(result => {
      if (controller.signal.aborted || !result.subtitle) return;
      setSelectedPlace(current => current?.id === pin.id ? { ...pin, subtitle: result.subtitle } : current);
    }).catch(() => {});
  };

  const startDirectionsTo = (place: SearchResult, fromHere = false) => {
    closeCategoryBrowsing();
    setSelectedPlace(null);
    setRoutingActive(true);
    setOrigin(fromHere ? place : null);
    setDestination(fromHere ? null : place);
    setActiveRouteField(fromHere ? 'destination' : 'origin');
  };

  // --- Report a POI correction (Tier 2 of docs/research/
  // 11-kakao-naver-poi-data-sourcing.md) ---
  // correctionTarget is a separate snapshot from selectedPlace, since
  // opening the sheet closes PlaceCard (same "one bottom sheet at a time"
  // pattern as startDirectionsTo above) — selectedPlace would already be
  // null by the time the sheet needs to know what it's reporting on.
  const correction = usePOICorrection();

  const handleOpenCorrection = () => {
    if (!selectedPlace) return;
    correction.open(selectedPlace);
    setSelectedPlace(null);
  };

  const toggleRouting = () => {
    if (routingActive) {
      setRoutingActive(false);
      clearRoute();
    } else {
      setRoutingActive(true);
      closeCategoryBrowsing(); // category chips don't mean anything mid-directions
      if (meetup.active) toggleMeetup(); // mutually exclusive top-level modes
      if (measure.active) toggleMeasure();
      setActiveRouteField('origin');
      // If a place is already selected (from search or a map tap), use it
      // as the destination right away — the common "look at a place, then
      // get directions to it" flow.
      if (selectedPlace) {
        setDestination(selectedPlace);
        setSelectedPlace(null);
      }
    }
  };

  const clearRoute = () => {
    cancelRoutePreview();
    setPreviewSuspended(false);
    setOrigin(null);
    setDestination(null);
    setRoute(null);
    navigation.end();
    alongRoute.close();
  };

  const directionsToSave = route && origin && destination ? makeSavedDirections(origin, destination, costing, preferPaved) : null;
  const directionsSaved = !!directionsToSave && savedDirections.some(item => item.id === directionsToSave.id);

  const changeSavedDirections = (update: Promise<SavedDirections[]>) => {
    void update.then(setSavedDirections).catch(error => {
      logError('directions:saved-update', error);
      Alert.alert(translate('Could not update saved directions.'));
    });
  };

  const openSavedDirections = (item: SavedDirections) => {
    closeUtilityPanels();
    closeCategoryBrowsing();
    clearRoute();
    setSelectedPlace(null);
    setCosting(item.costing);
    setPreferPaved(item.costing === 'auto' && item.preferPaved);
    setOrigin(isSavedLocation(item.origin) ? { ...item.origin, name: t('Saved location') } : item.origin);
    setDestination(isSavedLocation(item.destination) ? { ...item.destination, name: t('Saved location') } : item.destination);
    setActiveRouteField('destination');
    setRoutingActive(true);
  };

  const fitAfterPeekLayout = (height: number) => {
    if (height === measuredRoutePeek) return;
    setMeasuredRoutePeek(height);
    if (route && !navigationActive) fitRoutePreview(route, routeOptions.length, height);
  };
  const showRoutePanel =
    routingActive && !navigationActive && !pickingMapPointFor &&
    !!origin && !!destination && (routeLoading || !!route || !!routeError);

  // --- Modal coordinator ---
  // Every full-screen <Modal>-based panel App.tsx renders directly as a
  // singleton (everything below except the plain-overlay utility panels,
  // which never conflict with each other the same way, and SearchBox,
  // whose own several simultaneous instances each register their own id
  // — see src/search/SearchBox.tsx) reports its own "would like to be
  // shown" boolean here instead of driving its own <Modal>'s `visible`
  // prop directly — see src/modals/useModalCoordinator.ts's header
  // comment for why: two <Modal>s can't both be presented at once, and
  // this is what makes sure exactly one of these ever is, sequencing the
  // handoff through each one's own onDismiss. Each `desired` value below
  // is still just whatever the feature's own state already means —
  // nothing here changes when any of them individually becomes "wanted";
  // naming a slot here only asks the coordinator to also enforce mutual
  // exclusion with every other named slot (including SearchBox's, since
  // every id shares the one coordinator instance).
  const modals = {
    placeCard: useCoordinatedModal('placeCard', !routingActive && !!selectedPlace),
    categoryResults: useCoordinatedModal('categoryResults', !!activeCategory && categorySheetOpen && !routingActive),
    reportCorrection: useCoordinatedModal('reportCorrection', !!correction.target),
    alongRoute: useCoordinatedModal('alongRoute', alongRoute.wantsOpen),
    meetupResults: useCoordinatedModal('meetupResults', meetup.resultsVisible),
    listView: useCoordinatedModal('listView', lists.viewSheetVisible),
    hazardInfo: useCoordinatedModal('hazardInfo', !!hazards.selected),
    ferryPanel: useCoordinatedModal('ferryPanel', ferries.visible),
    diveSitesPanel: useCoordinatedModal('diveSitesPanel', diveSites.active),
    borderCrossingInfo: useCoordinatedModal('borderCrossingInfo', !!borderCrossings.selected),
    seasonalHighlights: useCoordinatedModal('seasonalHighlights', seasonal.visible),
    emergencyPanel: useCoordinatedModal('emergencyPanel', emergency.visible),
  };

  // --- Live Activity / Dynamic Island (iOS only) ---
  useLiveActivity(navigationActive, navigationArrived, upcomingManeuver, remainingTrip, costing, arrivalTime,
    rerouting ? t('Rerouting…') : guidanceStatus === 'offRoute' ? t('Connecting to your route…') : t('Waiting for GPS…'));

  // --- Launcher shortcuts / deep links (Android; see src/links) ---
  // A "Search" shortcut focuses the search box; "Directions" opens the panel; Home/Work/favorite
  // links select that saved place. Links carry ids only and never start navigation.
  const homeWork = useHomeWork();
  const [searchFocusTick, setSearchFocusTick] = useState(0);
  const openSavedPlace = (place: SearchResult | null | undefined) => {
    if (!place) return; // stale shortcut (the place was removed since)
    setSelectedPlace(place);
    recordRecentSearch(place);
    cameraRef.current?.flyTo({ center: [place.lon, place.lat], zoom: 16, duration: reduceMotion ? 0 : 500 });
  };
  useDeepLinks(link => {
    if (link.type === 'search') setSearchFocusTick(n => n + 1);
    else if (link.type === 'directions') {
      if (!routingActive && !navigationActive) toggleRouting();
    } else if (link.type === 'home') openSavedPlace(homeWork.home);
    else if (link.type === 'work') openSavedPlace(homeWork.work);
    else openSavedPlace([...favorites, ...recentSearches, homeWork.home, homeWork.work].find(p => p?.id === link.id));
  });
  useAndroidShortcuts(homeWork.home, homeWork.work, favorites, { home: t('Home'), work: t('Work') });

  // Quick, dismissable utility overlays (sharing/offline/lists/weather) —
  // unlike Directions/Meet Up/Measure's full "modes," each has its own
  // independent button, so without this they could otherwise render on
  // top of the plain search box or each other (closeUtilityPanels above
  // keeps at most one of these four open at a time; this keeps the
  // *other* top-of-screen UI out of their way too).
  const otherUtilityPanelOpen =
    sharing.panelVisible ||
    offlineMaps.visible ||
    lists.managerVisible ||
    hazards.reportVisible ||
    ferries.visible ||
    diveSites.active ||
    seasonal.visible ||
    emergency.visible ||
    profile.panelVisible ||
    moreMenu.visible ||
    mapStyleMenu.visible ||
    savedPlacesMenu.visible ||
    errorLog.visible;
  const anyUtilityPanelOpen = otherUtilityPanelOpen || weatherFeature.visible;

  // Android hardware/gesture Back: close the top-most thing the user opened,
  // innermost first, instead of letting Back exit the app. (Full-screen
  // <Modal> sheets handle their own Back via onRequestClose before this ever
  // fires; this covers the non-Modal panels and the top-level modes.) The
  // handler is re-registered every render so it always sees current state.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (dismissTopOverlay()) return true; // an open search dropdown closes first
      if (pickingMapPointFor) mapPicker.close();
      else if (navigationActive) handleEndNavigation();
      else if (anyUtilityPanelOpen) closeUtilityPanels();
      else if (routingActive) toggleRouting();
      else if (meetup.active) toggleMeetup();
      else if (measure.active) toggleMeasure();
      else if (fullPlaceVisible) setFullPlaceId(null);
      else if (selectedPlace) setSelectedPlace(null);
      else if (activeCategory) closeCategoryBrowsing();
      else return false; // nothing open — let Back do its normal thing
      return true;
    });
    return () => sub.remove();
  });

  // One row for both documents rather than two near-identical rows for a
  // rarely-tapped feature — see src/legal/api.ts's own comment for why
  // these open in the system browser instead of a native-rendered screen.
  const openLegalDocs = () => {
    Alert.alert(translate('Legal'), undefined, [
      { text: translate('Privacy Policy'), onPress: () => Linking.openURL(PRIVACY_POLICY_URL) },
      { text: translate('Terms of Service'), onPress: () => Linking.openURL(TERMS_OF_SERVICE_URL) },
      { text: translate('Cancel'), style: 'cancel' },
    ]);
  };

  // Console feature switches (see sharing/app/app_config.py) for the More-menu rows.
  const menuFeatureFlags: Record<string, boolean> = {
    meetup: features.meetup,
    measure: features.measure,
    weather: weatherEnabled,
    lists: features.savedLists,
    offline: features.offlineMaps,
    sharing: features.locationSharing,
    hazards: features.hazards,
    ferry: features.ferries,
    dive: features.diveSites,
    seasonal: features.seasonal || features.festivals,
    emergency: features.emergency,
  };

  const parkedAgeLabel = (savedAt: number) => {
    const { key, n } = parkedAge(savedAt, Date.now());
    return key === 'min' ? translate('{n} min ago', { n }) : key === 'hour' ? translate('{n} h ago', { n }) : translate('{n} days ago', { n });
  };

  const moreMenuItems: MoreMenuItem[] = [
    { key: 'meetup', icon: 'handshake', label: t('Meet Up'), onPress: () => { moreMenu.close(); toggleMeetup(); } },
    { key: 'measure', icon: 'ruler', label: t('Measure'), onPress: () => { moreMenu.close(); toggleMeasure(); } },
    { key: 'mapStyle', icon: 'layers', label: t('Map style'), onPress: mapStyleMenu.toggle },
    { key: 'offline', icon: 'download', label: t('Offline maps'), onPress: offlineMaps.toggle },
    {
      key: 'profile',
      icon: 'user',
      label: profile.profile ? profile.profile.nickname : translate('Sign in'),
      onPress: profile.toggle,
    },
    ...(Platform.OS === 'android'
      ? [
          {
            key: 'addWidget',
            icon: 'puzzle' as const,
            label: translate('Add widget to home screen'),
            onPress: async () => {
              moreMenu.close();
              if (!(await requestPinWidget())) {
                Alert.alert(translate('Add the widget'), translate('Long-press your home screen, choose Widgets, then BelizeMap.'));
              }
            },
          },
        ]
      : []),
    {
      key: 'language',
      icon: 'languages',
      label: translate('Language: {lang}', {
        lang: languagePreference === 'auto' ? translate('Auto') : languagePreference === 'es' ? 'Español' : 'English',
      }),
      onPress: cycleLanguage,
    },
    { key: 'units', icon: 'ruler', label: translate('Units: {units}', { units: translate(units === 'km' ? 'Kilometers' : 'Miles') }), onPress: toggleUnits },
    ...(weatherFeature.available
      ? [{ key: 'weather', icon: 'cloud-sun' as const, label: translate('Weather'), onPress: weatherFeature.toggle }]
      : []),
    { key: 'lists', icon: 'list', label: translate('Saved lists'), onPress: lists.toggleManager },
    { key: 'sharing', icon: 'share-2', label: translate('Share my location'), onPress: sharing.toggle },
    {
      key: 'hazards',
      icon: 'triangle-alert',
      label: translate('Road hazards'),
      onPress: hazards.toggleLayer,
      active: hazards.layerVisible,
    },
    { key: 'ferry', icon: 'ship', label: translate('Ferries & buses'), onPress: ferries.toggle },
    {
      key: 'dive',
      icon: 'rectangle-goggles',
      label: translate('Dive sites'),
      onPress: diveSites.toggle,
      active: diveSites.active,
    },
    { key: 'seasonal', icon: 'calendar-days', label: translate('Seasons & festivals'), onPress: seasonal.toggle },
    ...(parkedSpot
      ? [
          {
            key: 'carRoute',
            icon: 'car' as const,
            label: translate('Directions to my car ({age})', { age: parkedAgeLabel(parkedSpot.savedAt) }),
            onPress: directionsToCar,
          },
          { key: 'carClear', icon: 'circle-parking' as const, label: translate('Forget parked spot'), onPress: forgetParking },
        ]
      : [{ key: 'carSave', icon: 'circle-parking' as const, label: translate('I parked here'), onPress: saveParking }]),
    { key: 'tour', icon: 'compass', label: translate('Welcome tour'), onPress: () => { moreMenu.close(); setTourVisible(true); } },
    { key: 'emergency', icon: 'cloud-lightning', label: translate('Hurricanes & emergency'), onPress: emergency.toggle },
    { key: 'legal', icon: 'file-text', label: translate('Privacy & Terms'), onPress: openLegalDocs },
    { key: 'contact', icon: 'mail', label: translate('Contact / report a problem'), onPress: () => Linking.openURL(SUPPORT_URL) },
    { key: 'errorLog', icon: 'bug', label: translate('Error log'), onPress: errorLog.toggle },
  ];

  const clearHistory = () => {
    Alert.alert(t('Clear recent places'), t('Your recent searches will be removed from this phone. Saved places are not affected.'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Clear'), style: 'destructive', onPress: () => void clearRecentSearches().then(setRecentSearches) },
    ]);
  };
  const removeFromHistory = (id: string) => void removeRecentSearch(id).then(setRecentSearches);
  const showBrowseHeader = !routingActive && !navigationActive && !meetup.active && !measure.active && !otherUtilityPanelOpen && !fullPlaceVisible;
  const showBrowse = showBrowseHeader && !selectedPlace && !weatherFeature.visible;
  const showMapRail = !anyUtilityPanelOpen && !fullPlaceVisible && !pickingMapPointFor && !modals.categoryResults.visible;
  const showCustomOfflineZoom = features.offlineMaps && offlineMaps.visible && offlineMaps.selection === 'custom';
  const [browseHeaderHeight, setBrowseHeaderHeight] = useState(0);
  const [attributionHeight, setAttributionHeight] = useState(24);
  const railBottom = Math.max(28 + bottomInset, insets.bottom + 8);
  const logoBottom = attributionHeight + 5;
  const creditClearance = insets.bottom + logoBottom + 24;
  const scaleBottom = Math.max(railBottom + 30, creditClearance);
  const offlineStatusBottom = Math.max(135 + bottomInset, scaleBottom + 36);
  const mapHeaderTop = Math.max(48, insets.top + 6);
  const showOfflineStatus = mapAvailability.unavailable && !routingActive && !navigationActive && !meetup.active && !measure.active &&
    !anyUtilityPanelOpen && !selectedPlace && !activeCategory;

  const baseStyle = showSatellite ? STYLES.hybrid : scheme === 'dark' ? STYLES.dark : STYLES.basic;
  const mapStyle = useMemo(() => lang === 'en' ? baseStyle : {
    ...baseStyle,
    layers: baseStyle.layers.map(layer => layer.id.startsWith('regional-') && layer.type === 'symbol'
      ? { ...layer, layout: { ...layer.layout, 'text-field': ['get', 'name_es'] } }
      : layer),
  }, [baseStyle, lang]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={scheme === 'dark' || showSatellite ? 'light-content' : 'dark-content'} />
      <Map
        ref={mapRef}
        accessibilityLabel={Platform.OS === 'android'
          ? t('Map of Belize. Drag with two fingers to pan. Pinch with two fingers to zoom.')
          : undefined}
        style={[styles.map, { backgroundColor: colors.background }]}
        mapStyle={mapStyle as any}
        onPress={handleMapPress}
        onLongPress={handleMapLongPress}
        onRegionWillChange={handleRegionWillChange}
        onRegionIsChanging={({ nativeEvent: { center, zoom, pitch } }) => {
          mapPicker.onMove();
          scaleRef.current?.update(zoom, center[1], pitch);
          weatherFeature.onMapZoom(zoom, center[1]);
        }}
        onRegionDidChange={handleRegionDidChange}
        onDidFailLoadingMap={mapAvailability.check}
        onDidFinishRenderingFrame={recordMapLaunch}
        onDidFinishRenderingFrameFully={recordMapLaunch}
        // Native compass control: appears when the map is rotated away from
        // north, hides itself when facing north again, and resets bearing
        // to north when tapped — all built into MapLibre Native, no custom
        // touch handling needed (and none of the RN-overlay-vs-native-map
        // touch issues from src/search/SearchBox.tsx apply, since this is a
        // native map ornament, not an RN sibling view).
        compass
        compassHiddenFacingNorth
        compassPosition={{ top: mapHeaderTop + (showBrowseHeader ? Math.max(70, browseHeaderHeight) + 8 : 132), left: 12 }}
        logoPosition={{ bottom: logoBottom, left: 12 }}
        // Using our own AttributionFooter (below) instead of MapLibre
        // Native's built-in attribution button — see that component's own
        // comment for why (a documented history of native-side crashes
        // parsing HTML attribution strings out of style sources).
        attribution={false}>
        <Camera
          ref={cameraRef}
          initialViewState={{ center: BELIZE_CITY, zoom: INITIAL_ZOOM }}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          maxBounds={MAX_BOUNDS}
          // During navigation, MapLibre Native's own follow-camera takes
          // over centering + bearing (using GPS course — direction of
          // travel — rather than the compass, which is noisier in a moving
          // vehicle). Undefined the rest of the time, leaving the camera
          // fully manual as usual.
          trackUserLocation={followNavigationFix ? 'course' : undefined}
        />


        {locationEnabled && locationPermitted && (!navigationActive || hasNavigationFix) && (
          <NativeUserLocation mode={navigationActive ? 'course' : 'heading'} />
        )}

        {selectedPlace && !routingActive && (
          <Marker lngLat={[selectedPlace.lon, selectedPlace.lat]}>
            <View style={styles.pin} />
          </Marker>
        )}

        {activeCategory && !routingActive && (
          <CategoryLayer results={categoryResults} cameraRef={cameraRef} onSelect={handleSelectCategoryResult} reduceMotion={reduceMotion} />
        )}

        {origin && (
          <Marker lngLat={[origin.lon, origin.lat]} anchor={route ? 'bottom' : 'center'}>
            {route ? (
              <View style={styles.routeMarker} accessibilityLabel={t('Route start')}>
                <View style={[styles.routeMarkerLabel, { backgroundColor: colors.action, borderColor: colors.card }]}>
                  <Text style={[styles.routeMarkerText, { color: colors.onAction }]}>{t('Route start')}</Text>
                </View>
                <View style={[styles.routeMarkerDot, { backgroundColor: colors.action, borderColor: colors.card }]} />
              </View>
            ) : <View style={[styles.pin, styles.originPin]} />}
          </Marker>
        )}
        {destination && (
          <Marker lngLat={[destination.lon, destination.lat]} anchor={route ? 'bottom' : 'center'}>
            {route ? (
              <View style={styles.routeMarker} accessibilityLabel={t('Route finish')}>
                <View style={[styles.routeMarkerLabel, { backgroundColor: '#a5303c', borderColor: colors.card }]}>
                  <Text style={[styles.routeMarkerText, { color: '#ffffff' }]}>{t('Route finish')}</Text>
                </View>
                <View style={[styles.routeMarkerDot, { backgroundColor: '#a5303c', borderColor: colors.card }]} />
              </View>
            ) : <View style={styles.pin} />}
          </Marker>
        )}

        {sharing.viewedPosition && (
          <Marker lngLat={[sharing.viewedPosition.lon, sharing.viewedPosition.lat]}>
            <View style={[styles.sharedLocationDot, freshness(sharing.viewedPosition.updatedAt, Date.now()).stale && { opacity: 0.45 }]} />
          </Marker>
        )}

        {meetup.active &&
          meetup.participants.map(
            (p, i) =>
              p && (
                <Marker key={i} lngLat={[p.lon, p.lat]}>
                  <View style={[styles.pin, { backgroundColor: PARTICIPANT_COLORS[i] }]} />
                </Marker>
              ),
          )}
        {meetup.resultsVisible &&
          meetup.candidates.map((c, i) => (
            <Marker
              key={c.place.id}
              lngLat={[c.place.lon, c.place.lat]}
              onPress={() => handleSelectMeetupCandidate(c)}>
              <View style={[styles.categoryDot, i === 0 && styles.meetupTopPickDot]} />
            </Marker>
          ))}

        {measure.active && measure.mode === 'distance' && measure.points.length > 1 && (
          <GeoJSONSource
            id="measure-line"
            data={{ type: 'LineString', coordinates: measure.points.map(p => [p.lon, p.lat]) }}>
            <Layer
              id="measure-line-layer"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': '#d9773f', 'line-width': 4, 'line-dasharray': [2, 1.5] }}
            />
          </GeoJSONSource>
        )}

        {measure.active && measure.mode === 'area' && measure.points.length > 2 && (
          <GeoJSONSource
            id="measure-polygon"
            data={{ type: 'Polygon', coordinates: [toClosedRing(measure.points)] }}>
            <Layer id="measure-polygon-fill" type="fill" paint={{ 'fill-color': '#d9773f', 'fill-opacity': 0.25 }} />
            <Layer id="measure-polygon-outline" type="line" paint={{ 'line-color': '#d9773f', 'line-width': 3 }} />
          </GeoJSONSource>
        )}

        {measure.active &&
          measure.points.map((p, i) => (
            <Marker key={i} lngLat={[p.lon, p.lat]}>
              <View style={styles.measureVertexDot} />
            </Marker>
          ))}

        <RouteMapLayers route={route} alternatives={routeOptions} selectedIndex={routeIndex}
          scheme={scheme} satellite={showSatellite} costing={costing} progress={navigation.displayProgress} />

        {hazards.layerVisible && <HazardLayer hazards={hazards.list} onSelect={hazards.select} />}

        {ferries.visible &&
          // Dedupe by name — the same stop (e.g. "San Pedro") appears
          // across several routes, and each should only get one pin. Not
          // `new Map(...)` — this file imports MapLibre's own `Map`
          // component under that exact name, which shadows the built-in
          // JS Map class (see src/hazards wiring for the same gotcha).
          ferries.routes
            .flatMap(r => r.stops)
            .filter((stop, i, all) => all.findIndex(s => s.name === stop.name) === i)
            .map(stop => (
              <Marker key={stop.name} lngLat={[stop.lon, stop.lat]}>
                <View style={styles.ferryPin}>
                  <Icon name="ship" color="#2b6cb0" size={15} />
                </View>
              </Marker>
            ))}

        {diveSites.active &&
          diveSites.sites.map(site => (
            <Marker key={site.id} lngLat={[site.lon, site.lat]} onPress={() => handleDiveSiteDirections(site)}>
              <View style={styles.divePin}>
                <Icon name="rectangle-goggles" color="#2f7d6c" size={15} />
              </View>
            </Marker>
          ))}

        {parkedSpot && (
          <Marker lngLat={[parkedSpot.lon, parkedSpot.lat]} onPress={directionsToCar}>
            <View style={styles.parkedPin} accessible accessibilityLabel={translate('My parked car')}>
              <Icon name="circle-parking" color="#2b6cb0" size={17} />
            </View>
          </Marker>
        )}

        {borderCrossings.crossings.map(crossing => (
          <Marker
            key={crossing.id}
            lngLat={[crossing.lon, crossing.lat]}
            onPress={() => borderCrossings.select(crossing)}>
            <View style={styles.borderPin}>
              <Icon name="flag" color="#785f30" size={14} />
            </View>
          </Marker>
        ))}

        {seasonal.visible &&
          visibleHighlights
            .filter((h): h is typeof h & { location: NonNullable<(typeof h)['location']> } => !!h.location)
            .map(h => (
              <Marker key={h.id} lngLat={[h.location.lon, h.location.lat]}>
                <View style={styles.seasonalPin}>
                  <Icon name="calendar-days" color="#247739" size={14} />
                </View>
              </Marker>
            ))}
      </Map>

      {!showBrowseHeader && <RemoteBanner />}
      <OverlayHost />

      <AttributionFooter showSatelliteCredit={showSatellite} bottomInset={insets.bottom} onHeightChange={setAttributionHeight} />

      {showBrowseHeader && (
        <View
          pointerEvents="box-none"
          style={[styles.browseHeader, { top: mapHeaderTop }]}
          onLayout={event => setBrowseHeaderHeight(event.nativeEvent.layout.height)}>
          <RemoteBanner inline />
          <View style={styles.searchRow}>
            <SearchBox
              id="main"
              inline
              focusTick={searchFocusTick}
              onSelect={handleSelect}
              recentSearches={recentSearches}
              favorites={favorites}
              onRemoveRecent={removeFromHistory}
            />
            {features.directions && (
              <MapButton icon="route" label={t('Directions')} caption={t('Directions')} primary onPress={toggleRouting} />
            )}
          </View>
          {features.categories && <CategoryBar active={activeCategory} onSelect={handleSelectCategory} />}
          {showBrowse && features.categories && activeCategory && !categorySheetOpen && (
            <View pointerEvents="box-none" style={styles.categoryMapActions}>
              <MapButton icon="search" primary label={t('Search this area')} caption={t('Search this area')} onPress={refreshCategory} />
              <MapButton icon="list" label={t('Show nearby results')} caption={t('Results')} onPress={() => setCategorySheetOpen(true)} />
            </View>
          )}
          <View
            pointerEvents="box-none"
            style={styles.browseTools}>
            {weatherFeature.available && weatherFeature.weather && (
              <WeatherButton weather={weatherFeature.weather} air={weatherFeature.air}
                locationName={weatherFeature.locationName} unit={weatherFeature.tempUnit} onPress={weatherFeature.toggle} />
            )}
            <View pointerEvents="box-none" style={styles.browseControlStack}>
              <MapButton icon="layers" label={t('Map style')} onPress={mapStyleMenu.toggle} selected={showSatellite} />
              {showBrowse && <MapButton icon="bookmark" label={t('Your places')} onPress={savedPlacesMenu.toggle} />}
            </View>
          </View>
        </View>
      )}

      {meetup.active && (
        <MeetupPanel
          participants={meetup.participants}
          slotIds={meetup.slotIds}
          activeIndex={meetup.activeParticipantIndex}
          onFocusParticipant={meetup.setActiveParticipantIndex}
          onSelectParticipant={meetup.selectParticipant}
          onClearParticipant={meetup.clearParticipant}
          onUseCurrentLocation={meetup.fillCurrentLocation}
          onUseSharedLocation={meetup.fillFromSharedCode}
          liveShareCodes={meetup.liveShareCodes}
          sharedLocationError={meetup.sharedLocationError}
          onAddParticipant={meetup.addParticipant}
          onRemoveParticipant={meetup.removeParticipant}
          onFindMeetupPoint={meetup.findMeetupPoint}
          finding={meetup.loading}
          onClose={toggleMeetup}
          recentSearches={recentSearches}
          favorites={favorites}
        />
      )}

      <MeetupResultsSheet
        visible={modals.meetupResults.visible}
        loading={meetup.loading}
        error={meetup.error}
        candidates={meetup.candidates}
        onSelect={handleSelectMeetupCandidate}
        onClose={meetup.closeResults}
        onDismiss={modals.meetupResults.onDismiss}
      />

      {measure.active && (
        <MeasureBar
          mode={measure.mode}
          onChangeMode={measure.changeMode}
          pointCount={measure.points.length}
          totalLabel={measure.totalLabel}
          onUndo={measure.undo}
          onClear={measure.clear}
          onClose={toggleMeasure}
          gpxEnabled={features.gpx}
          onShareGpx={() => shareGpx(t('Measured path'), measure.points.map(p => [p.lon, p.lat] as [number, number]))}
          onImportGpx={importGpxText}
        />
      )}

      {routingActive && !navigationActive && !pickingMapPointFor && (
        <DirectionsSearchPanel
          origin={origin}
          destination={destination}
          activeField={activeRouteField}
          onFocusField={setActiveRouteField}
          onSelectOrigin={handleSelectOrigin}
          onSelectDestination={handleSelectDestination}
          onClearOrigin={handleClearOrigin}
          onClearDestination={handleClearDestination}
          onSwap={handleSwapRoutePoints}
          onUseCurrentLocation={handleUseCurrentLocationAsOrigin}
          onPickOnMap={mapPicker.open}
          onClose={toggleRouting}
          recentSearches={recentSearches}
          favorites={favorites}
        />
      )}

      {pickingMapPointFor && (
        <MapPointPicker
          field={pickingMapPointFor}
          preview={mapPicker.preview}
          loading={mapPicker.loading}
          onCancel={mapPicker.close}
          onConfirm={handleConfirmMapPick}
        />
      )}

      {showOfflineStatus && (
        <View style={[styles.offlineStatus, { backgroundColor: colors.card, bottom: offlineStatusBottom }]}>
          <Text accessibilityLiveRegion="polite" style={[styles.offlineStatusText, { color: colors.textPrimary }]}>
            {t(offlineMaps.coverage === 'covered' ? 'Downloaded map at screen center'
              : offlineMaps.coverage === 'zoom-out' ? 'Zoom out for downloaded map detail.'
                : offlineMaps.coverage === 'uncovered' && features.offlineMaps
                  ? showSatellite ? 'No satellite download at screen center' : 'No downloaded map at screen center'
                  : 'Map service unavailable')}
          </Text>
          {features.offlineMaps && (
            <Pressable onPress={offlineMaps.toggle} accessibilityRole="button" style={styles.offlineStatusAction}>
              <Text style={[styles.offlineStatusActionLabel, { color: colors.accent }]}>{t('Offline maps')}</Text>
            </Pressable>
          )}
        </View>
      )}

      <NavigationBar
        visible={navigationActive}
        arrived={navigationArrived}
        guidanceStatus={guidanceStatus}
        summaryText={
          tripSummaryStats
            ? tripSummaryStats.avgMph !== null
              ? t('Trip complete · {dist} in {min} min · avg {mph} mph', {
                  dist: formatDistance(tripSummaryStats.distanceKm),
                  min: Math.max(1, Math.round(tripSummaryStats.durationMin)),
                  mph: Math.round(tripSummaryStats.avgMph),
                })
              : t('Trip complete')
            : null
        }
        icon={upcomingManeuver?.maneuver.type ?? 0}
        instruction={upcomingManeuver?.maneuver.instruction ?? ''}
        distanceToManeuverKm={upcomingManeuver?.distanceToManeuverKm ?? null}
        remainingDistanceKm={remainingTrip?.distanceKm ?? 0}
        remainingDurationMin={remainingTrip?.durationMin ?? 0}
        arrivalTime={arrivalTime}
        rerouting={rerouting}
        speedMph={navigationSpeedMph}
        speedLimitMph={speedLimitMph}
        bottomInset={bottomInset}
        viewMode={navFollowing && !navOverview ? 'overview' : 'recenter'}
        onToggleView={toggleNavOverview}
        voiceOn={voice.voiceOn}
        voiceAvailable={voice.voiceAvailable}
        onToggleVoice={voice.toggleVoice}
        costing={costing}
        onEnd={handleEndNavigation}
        onShareEta={
          arrivalTime && destination
            ? () =>
                Share.share({
                  message: t("I'm on my way to {place} and should arrive around {time} (Belize time). — sent from BelizeMap", {
                    place: destination.name,
                    time: formatBelizeArrivalTime(arrivalTime, lang),
                  }),
                }).catch(() => {})
            : undefined
        }
      />

      {(showMapRail || showCustomOfflineZoom) && (
        <View pointerEvents="box-none" style={[styles.mapRail, { bottom: selectedPlace ? placePeekHeight + 10 : railBottom }]}>
          {showBrowse && (
            <MapButton
              icon="ellipsis"
              label={t('Map tools')}
              onPress={moreMenu.toggle}
              selected={hazards.layerVisible || diveSites.active}
            />
          )}
          <View style={[surfaces.floating, surfaces.control, { backgroundColor: colors.card, borderColor: colors.dividerStrong }]}>
            <MapButton icon="plus" label={t('Zoom in')} onPress={() => zoomControls.step(1)} disabled={!zoomControls.canZoomIn} flush />
            <View style={[styles.zoomDivider, { backgroundColor: colors.dividerStrong }]} />
            <MapButton icon="minus" label={t('Zoom out')} onPress={() => zoomControls.step(-1)} disabled={!zoomControls.canZoomOut} flush />
          </View>
          {showMapRail && <MapButton
            icon="locate-fixed"
            label={t('Show my location')}
            onPress={handleLocateMe}
            busy={flyToLocationPending}
            selected={locationCentered && !selectedPlace}
          />}
        </View>
      )}

      <View pointerEvents="none" style={[styles.browseSecondary, { bottom: scaleBottom }]}>
        <MapScale ref={scaleRef} initialZoom={INITIAL_ZOOM} visible={showBrowse} />
      </View>

      {hazards.layerVisible &&
        !hazards.reportVisible &&
        !routingActive &&
        !navigationActive &&
        !meetup.active &&
        !measure.active && (
          <View style={[styles.reportHazardPillWrap, { bottom: styles.reportHazardPillWrap.bottom + bottomInset }]} pointerEvents="box-none">
            <Pressable
              style={styles.reportHazardPill}
              onPress={hazards.openReport}
              accessibilityRole="button"
              accessibilityLabel={t('Report a road hazard')}>
              <Icon name="triangle-alert" color="#FFFFFF" size={17} />
              <Text style={styles.reportHazardPillLabel}>{t('Report hazard')}</Text>
            </Pressable>
          </View>
        )}

      <SavedPlacesPanel
        visible={savedPlacesMenu.visible}
        savedPlaces={savedPlaces}
        onEditSavedPlace={async (id, details) => setSavedPlaces(await updateFavoriteDetails(id, details))}
        recentPlaces={recentSearches}
        savedDirections={savedDirections}
        onSelectDirections={features.directions ? openSavedDirections : undefined}
        onRemoveDirections={id => changeSavedDirections(removeSavedDirections(id))}
        onClose={savedPlacesMenu.close}
        onSelect={place => {
          savedPlacesMenu.close();
          closeCategoryBrowsing();
          openSavedPlace(place);
        }}
        onRemoveRecent={removeFromHistory}
        onClearRecent={clearHistory}
        onOpenLists={features.savedLists ? lists.toggleManager : undefined}
      />

      <MoreMenu visible={moreMenu.visible} onClose={moreMenu.close} items={moreMenuItems.filter(i => menuFeatureFlags[i.key] !== false)} />
      <MapStylePanel
        visible={mapStyleMenu.visible}
        onClose={mapStyleMenu.close}
        satelliteAvailable={features.satellite}
        satellite={showSatellite}
        onChangeSatellite={setSatelliteSelected}
      />

      <ErrorLogPanel
        visible={errorLog.visible}
        onClose={errorLog.close}
        entries={errorLog.entries}
        onClear={errorLog.clear}
      />

      <WeatherWidget
        visible={weatherFeature.visible}
        onClose={weatherFeature.close}
        loading={weatherFeature.loading}
        weather={weatherFeature.weather}
        air={weatherFeature.air}
        failed={weatherFeature.failed}
        locationName={weatherFeature.locationName}
        onRefresh={weatherFeature.refresh}
        unit={weatherFeature.tempUnit}
        onToggleUnit={weatherFeature.toggleTempUnit}
      />

      <ListsManagerPanel
        visible={lists.managerVisible}
        onClose={lists.closeManager}
        favorites={favorites}
        localLists={lists.localLists}
        creating={lists.creating}
        deleting={lists.deleting}
        onCreateList={lists.createList}
        onDeleteList={lists.deleteLocalList}
        viewCodeInput={lists.viewCodeInput}
        onChangeViewCodeInput={lists.setViewCodeInput}
        onViewCode={lists.viewListCode}
        viewingBusy={lists.viewingBusy}
        viewingError={lists.viewingError}
      />

      <ListViewSheet
        visible={modals.listView.visible}
        list={lists.viewedList}
        onSelect={handleSelectListPlace}
        onClose={lists.closeViewSheet}
        onDismiss={modals.listView.onDismiss}
      />

      <OfflineMapsPanel
        visible={offlineMaps.visible}
        onClose={offlineMaps.close}
        selection={offlineMaps.selection}
        onSelectArea={offlineMaps.selectArea}
        downloadStyle={offlineMaps.style}
        label={offlineMaps.label}
        suggestedLabel={offlineMaps.suggestedLabel}
        onChangeLabel={offlineMaps.setLabel}
        onDownload={offlineMaps.downloadSelectedArea}
        onPauseDownload={offlineMaps.pauseDownload}
        downloading={offlineMaps.downloading}
        mapUnavailable={mapAvailability.unavailable}
        downloadStatus={offlineMaps.downloadStatus}
        downloadError={offlineMaps.downloadError}
        packs={offlineMaps.packs}
        estimatedTiles={offlineMaps.estimatedTiles}
        estimatedBytes={offlineMaps.estimatedBytes}
        satelliteAvailable={features.satellite}
        onResumePack={offlineMaps.resumePack}
        onDownloadPackPlaces={offlineMaps.downloadPackPlaces}
        onDeletePack={offlineMaps.deletePack}
      />

      <SharingPanel
        visible={sharing.panelVisible}
        onClose={sharing.close}
        myCode={sharing.myCode}
        sharingBusy={sharing.busy}
        sharingError={sharing.error}
        onStartSharing={sharing.startSharing}
        stopPending={sharing.stopPending}
        resumeRequired={sharing.resumeRequired}
        onResumeSharing={sharing.resumeSharing}
        onStopSharing={sharing.stopSharing}
        viewingActive={sharing.viewingActive}
        viewedLabel={
          sharing.viewedPosition
            ? `${sharing.viewedPosition.label ?? t('Shared location')} · ${(() => {
                const f = freshness(sharing.viewedPosition.updatedAt, Date.now());
                return f.key === 'now' ? t('updated just now') : f.key === 'min' ? t('updated {n} min ago', { n: f.n }) : t('updated {n} h ago', { n: f.n });
              })()}`
            : null
        }
        viewingBusy={sharing.viewingBusy}
        viewingError={sharing.viewingError}
        onStartViewing={sharing.startViewing}
        onStopViewing={sharing.stopViewing}
      />

      <PlaceCard
        visible={modals.placeCard.visible}
        place={routingActive ? null : selectedPlace}
        expanded={fullPlaceVisible}
        peekHeight={placePeekHeight}
        travelPreview={travelPreview}
        isFavorite={isSelectedPlaceFavorite}
        onExpand={() => setFullPlaceId(selectedPlace?.id ?? null)}
        onCollapse={() => setFullPlaceId(null)}
        onPeekHeightChange={setPlacePeekHeight}
        onClose={() => setSelectedPlace(null)}
        onDirections={() => selectedPlace && startDirectionsTo(selectedPlace)}
        onDirectionsFrom={() => selectedPlace && startDirectionsTo(selectedPlace, true)}
        onToggleFavorite={handleToggleFavorite}
        onReportIssue={handleOpenCorrection}
        onDismiss={modals.placeCard.onDismiss}
      />

      <ReportCorrectionSheet
        visible={modals.reportCorrection.visible}
        placeName={correction.target?.name ?? ''}
        submitting={correction.submitting}
        error={correction.error}
        onClose={correction.close}
        onSubmit={correction.submit}
        onDismiss={modals.reportCorrection.onDismiss}
      />

      <CategoryResultsSheet
        visible={modals.categoryResults.visible}
        loading={categoryLoading}
        downloaded={categoryDownloaded}
        error={categoryError}
        categoryLabel={activeCategory ? categoryLabel(activeCategory) : ''}
        radiusKm={remoteConfig.map.categorySearchRadiusKm}
        results={categoryResults}
        onBrowseMap={() => setCategorySheetOpen(false)}
        onRetry={refreshCategory}
        onSelect={handleSelectCategoryResult}
        onClose={closeCategoryBrowsing}
        onDismiss={modals.categoryResults.onDismiss}
      />

      <RoutePanel
        visible={showRoutePanel && !alongRoute.wantsOpen && !modals.alongRoute.visible}
        onPeekLayout={fitAfterPeekLayout}
        loading={routeLoading}
        error={routeError}
        onRetry={retryRoutePreview}
        route={route}
        costing={costing}
        onChangeCosting={c => {
          setCosting(c);
          if (c !== 'auto') setPreferPaved(false);
        }}
        preferPaved={preferPaved}
        onTogglePreferPaved={() => setPreferPaved(p => !p)}
        onClear={() => {
          clearRoute();
          setRoutingActive(false);
        }}
        onStartNavigation={handleStartNavigation}
        onSearchAlongRoute={alongRoute.open}
        directionsSaved={directionsSaved}
        onToggleSavedDirections={directionsToSave ? () => changeSavedDirections(toggleSavedDirections(directionsToSave)) : undefined}
        alternatives={routeOptions.map(r => ({ distanceKm: r.distanceKm, durationMin: r.durationMin }))}
        selectedIndex={routeIndex}
        onSelectAlternative={selectAlternative}
        gpxEnabled={features.gpx}
        onShareGpx={() => route && shareGpx(`${origin?.name ?? ''} → ${destination?.name ?? ''}`.trim(), route.geometry.coordinates as [number, number][])}
      />

      <AlongRouteSheet
        visible={modals.alongRoute.visible}
        activeCategory={alongRoute.category}
        loading={alongRoute.loading}
        error={alongRoute.error}
        results={alongRoute.results}
        onSelectCategory={alongRoute.selectCategory}
        onSelectResult={handleSelectAlongRouteResult}
        onClose={alongRoute.close}
        onDismiss={() => {
          // Composes both: the coordinator's own bookkeeping (frees the
          // floor for the next slot) and alongRoute's own content reset —
          // deliberately deferred to here, not to close() itself, so the
          // sheet's category/results don't flash empty while its Modal is
          // still visibly mid-slide-out. See useAlongRoute.ts's own doc
          // comment for the full reasoning.
          modals.alongRoute.onDismiss();
          alongRoute.onDismissed();
        }}
      />

      <ReportHazardSheet
        visible={hazards.reportVisible}
        onClose={hazards.closeReport}
        locationLabel={hazards.locationLabel}
        submitting={hazards.reportSubmitting}
        error={hazards.reportError}
        onSubmit={hazards.submitReport}
      />

      <HazardInfoCard
        visible={modals.hazardInfo.visible}
        hazard={hazards.selected}
        isMine={hazards.isSelectedMine}
        confirming={hazards.confirming}
        deleting={hazards.deleting}
        reportingIssue={hazards.reportingIssue}
        onClose={() => hazards.select(null)}
        onConfirm={hazards.confirmSelected}
        onDelete={hazards.deleteSelected}
        onReportIssue={hazards.reportSelectedIssue}
        onDismiss={modals.hazardInfo.onDismiss}
      />

      <FerryPanel
        visible={modals.ferryPanel.visible}
        loading={ferries.loading}
        error={ferries.error}
        routes={ferries.routes}
        onClose={ferries.close}
        onDismiss={modals.ferryPanel.onDismiss}
      />

      <DiveSitesPanel
        visible={modals.diveSitesPanel.visible}
        loading={diveSites.loading}
        error={diveSites.error}
        sites={diveSites.sites}
        onClose={diveSites.close}
        onDirections={handleDiveSiteDirections}
        onDismiss={modals.diveSitesPanel.onDismiss}
      />

      <SeasonalHighlightsPanel
        visible={modals.seasonalHighlights.visible}
        loading={seasonal.loading}
        error={seasonal.error}
        highlights={visibleHighlights}
        onClose={seasonal.close}
        onDismiss={modals.seasonalHighlights.onDismiss}
      />

      <OnboardingOverlay visible={tourVisible} onDone={closeTour} />

      <EmergencyPanel
        visible={modals.emergencyPanel.visible}
        loading={emergency.loading}
        unavailable={emergency.unavailable}
        storms={emergency.storms}
        onClose={emergency.close}
        onDismiss={modals.emergencyPanel.onDismiss}
      />

      <ProfilePanel
        visible={profile.panelVisible}
        onClose={profile.close}
        profile={profile.profile}
        loading={profile.loading}
        sessionPending={profile.sessionPending}
        sessionStorageUnavailable={profile.sessionStorageUnavailable}
        onRetrySession={profile.retrySession}
        busy={profile.busy}
        accountOptions={profile.accountOptions}
        notice={profile.notice}
        onClearFeedback={profile.clearFeedback}
        error={profile.error}
        onSignUpWithEmail={profile.signUpWithEmail}
        onLogInWithEmail={profile.logInWithEmail}
        onSignInWithApple={profile.signInWithApple}
        onSendPasswordReset={profile.sendPasswordReset}
        onResetPassword={profile.resetPassword}
        onSignOut={profile.signOut}
        onUpdateNickname={profile.updateNickname}
        onUpdateAvatar={profile.updateAvatar}
        onDeleteAccount={profile.deleteAccount}
        onVerifyEmail={profile.verifyEmail}
        onResendVerificationCode={profile.resendVerificationCode}
      />

      <BorderCrossingInfoCard
        visible={modals.borderCrossingInfo.visible}
        crossing={borderCrossings.selected}
        onClose={() => borderCrossings.select(null)}
        onDirections={handleBorderCrossingDirections}
        onDismiss={modals.borderCrossingInfo.onDismiss}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  pin: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#d9534f',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  routeMarker: { alignItems: 'center' },
  routeMarkerLabel: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1.5 },
  routeMarkerText: { fontSize: 12, fontWeight: '700' },
  routeMarkerDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, marginTop: 1 },
  originPin: {
    backgroundColor: '#2f9e44',
  },
  categoryDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#2f7d6c',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  ferryPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#2b6cb0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  divePin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#2f7d6c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  parkedPin: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#2b6cb0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  borderPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#8a6d3b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seasonalPin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#2f9e44',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineStatus: {
    position: 'absolute',
    left: 16,
    maxWidth: '70%',
    borderRadius: 14,
    paddingTop: 10,
    paddingHorizontal: 12,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  offlineStatusText: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  offlineStatusAction: {
    minHeight: 44,
    justifyContent: 'center',
    marginTop: -8,
  },
  offlineStatusActionLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  meetupTopPickDot: {
    backgroundColor: '#d9a441',
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  browseHeader: { position: 'absolute', left: 0, right: 0, zIndex: 10, gap: 8 },
  searchRow: { marginHorizontal: 14, flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  mapRail: { position: 'absolute', right: 12, alignItems: 'flex-end', gap: 8, zIndex: 8 },
  browseSecondary: { position: 'absolute', left: 12, alignItems: 'flex-start', gap: 8, zIndex: 8 },
  zoomDivider: { height: StyleSheet.hairlineWidth },
  categoryMapActions: { flexDirection: 'row', justifyContent: 'center', marginHorizontal: 14, gap: 8 },
  browseTools: { flexDirection: 'row', alignItems: 'flex-start', marginHorizontal: 14 },
  browseControlStack: { marginLeft: 'auto', alignItems: 'flex-end', gap: 8 },
  reportHazardPillWrap: {
    position: 'absolute',
    bottom: 24,
    left: 12,
    right: 12,
    alignItems: 'center',
  },
  reportHazardPill: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    minHeight: 44,
    backgroundColor: '#b3261e',
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 18,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 5,
  },
  reportHazardPillLabel: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  sharedLocationDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#00b8d4',
    borderWidth: 3,
    borderColor: '#ffffff',
  },
  measureVertexDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#d9773f',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
});

export default App;
