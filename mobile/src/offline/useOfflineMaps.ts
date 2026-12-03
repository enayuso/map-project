/**
 * State + handlers for the offline-maps utility panel. See api.ts's own
 * header comment for why this is a thin download-management UI over
 * MapLibre Native's own built-in offline pack system, not custom online/
 * offline-switching logic. Extracted out of App.tsx — see
 * src/errors/useErrorLog.ts's header comment for why these utility-panel
 * features are being pulled into their own hooks.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { LngLat, LngLatBounds, MapRef, OfflinePackStatus } from '@maplibre/maplibre-react-native';
import { deleteOfflinePack, downloadArea, listOfflinePacks, type OfflineStyle, type PackMetadata } from './api';
import { estimateTileCount, MAX_OFFLINE_ZOOM } from './estimate';
import type { PackListItem, PlaceDownloadStatus } from './OfflineMapsPanel';
import { logError } from '../errors/logger';
import { translate } from '../i18n/translate';
import { fetchOfflinePlacePages, OfflinePlaceAreaTooLargeError } from '../search/api';
import { getOfflinePlaceDownload, removeOfflinePlaces, saveOfflinePlaces } from './places';

export type UseOfflineMaps = {
  visible: boolean;
  toggle: () => void;
  close: () => void;
  label: string;
  suggestedLabel: string;
  setLabel: (label: string) => void;
  downloading: boolean;
  downloadStatus: OfflinePackStatus | null;
  downloadError: string | null;
  packs: PackListItem[];
  estimatedTiles: number | null;
  estimatedBytes: number | null;
  coverage: 'unknown' | 'covered' | 'uncovered';
  updateCoverage: (center: LngLat, zoom: number) => void;
  updateEstimate: () => void;
  downloadCurrentArea: () => Promise<void>;
  downloadPackPlaces: (id: string) => Promise<void>;
  deletePack: (id: string) => Promise<void>;
};

function areaName([west, south, east, north]: LngLatBounds): string {
  const lat = (south + north) / 2;
  const lon = (west + east) / 2;
  if (Math.abs(lat - 17.4995) < 0.025 && Math.abs(lon + 88.19) < 0.025 && north - south < 0.15 && east - west < 0.15) {
    return translate('Belize City');
  }
  if (Math.abs(lat - 18.075) < 0.025 && Math.abs(lon + 88.56) < 0.025 && north - south < 0.15 && east - west < 0.15) {
    return translate('Orange Walk Town');
  }
  return `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
}

export function useOfflineMaps(
  mapRef: RefObject<MapRef | null>,
  closeUtilityPanels: () => void,
  showSatellite: boolean,
  minZoom: number,
  initialZoom: number,
  checkCoverage = false,
): UseOfflineMaps {
  const [visible, setVisible] = useState(false);
  const [label, setLabel] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState<OfflinePackStatus | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [packs, setPacks] = useState<PackListItem[]>([]);
  const [placeStatuses, setPlaceStatuses] = useState<Record<string, PlaceDownloadStatus>>({});
  const [packsLoaded, setPacksLoaded] = useState(false);
  const [suggestedLabel, setSuggestedLabel] = useState('');
  const [view, setView] = useState<{ center: LngLat; zoom: number } | null>(null);

  const [estimatedTiles, setEstimatedTiles] = useState<number | null>(null);
  const estimateRequest = useRef({ id: 0 });
  const packRefreshId = useRef(0);
  const downloadInProgress = useRef(false);
  const tileDownloadId = useRef(0);
  const placeDownloads = useRef(new Map<string, { controller: AbortController; done: Promise<void> }>());
  const deletingPacks = useRef(new Set<string>());
  const style: OfflineStyle = showSatellite ? 'hybrid' : 'basic';

  const refreshPacks = useCallback(async () => {
    const request = ++packRefreshId.current;
    try {
      const rawPacks = await listOfflinePacks();
      const items = await Promise.all(rawPacks.map(async (pack): Promise<PackListItem> => {
        const status = await pack.status();
        const places = status.state === 'complete' ? await getOfflinePlaceDownload(pack.id).catch(error => {
          logError('offline:places:read', error);
          return null;
        }) : null;
        return {
          id: pack.id,
          bounds: pack.bounds,
          metadata: pack.metadata as PackMetadata,
          sizeBytes: status.completedResourceSize,
          tileCount: status.completedTileCount,
          resourceCount: status.state === 'complete' ? status.completedResourceCount : 0,
          hasPlaces: places !== null,
          placesStatus: places ? 'ready' : 'missing',
          placesDownloadedAt: places?.downloadedAt,
        };
      }));
      if (request === packRefreshId.current) {
        setPacks(items);
        setPacksLoaded(true);
      }
    } catch (error) {
      logError('offline:list', error);
      if (request === packRefreshId.current) setDownloadError(translate('Could not read downloaded areas.'));
    }
  }, []);

  const readArea = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return null;
    const [bounds, zoom] = await Promise.all([map.getBounds(), map.getZoom()]);
    return {
      bounds,
      minZoom: Math.min(MAX_OFFLINE_ZOOM, Math.max(minZoom, Math.floor(zoom ?? initialZoom) - 2)),
    };
  }, [mapRef, minZoom, initialZoom]);

  const updateEstimate = useCallback(() => {
    if (!visible) return;
    const request = ++estimateRequest.current.id;
    readArea()
      .then(area => {
        if (request === estimateRequest.current.id) {
          setEstimatedTiles(area && estimateTileCount(area.bounds, area.minZoom, style));
          setSuggestedLabel(area ? areaName(area.bounds) : '');
        }
      })
      .catch(() => {
        if (request === estimateRequest.current.id) {
          setEstimatedTiles(null);
          setSuggestedLabel('');
        }
      });
  }, [visible, readArea, style]);

  useEffect(() => {
    if (visible || checkCoverage) refreshPacks();
  }, [visible, checkCoverage, refreshPacks]);

  const updateCoverage = useCallback((center: LngLat, zoom: number) => {
    if (checkCoverage) setView({ center, zoom });
  }, [checkCoverage]);

  useEffect(() => {
    const map = mapRef.current;
    if (!checkCoverage || !map) return;
    let current = true;
    Promise.all([map.getCenter(), map.getZoom()]).then(([center, zoom]) => {
      if (current && center && zoom != null) updateCoverage(center, zoom);
    }).catch(() => {});
    return () => { current = false; };
  }, [checkCoverage, mapRef, updateCoverage]);

  useEffect(() => {
    const request = estimateRequest.current;
    updateEstimate();
    return () => { request.id++; };
  }, [updateEstimate]);

  const comparablePacks = packs.filter(pack => pack.metadata?.style === style && pack.resourceCount > 0 && pack.tileCount > 0);
  const estimatedBytes = estimatedTiles && comparablePacks.length
    ? Math.round(estimatedTiles * comparablePacks.reduce((sum, pack) => sum + pack.sizeBytes, 0) /
      comparablePacks.reduce((sum, pack) => sum + pack.tileCount, 0))
    : null;

  const coverage = !checkCoverage || !packsLoaded || !view ? 'unknown' : packs.some(pack => {
    if (!pack.resourceCount || pack.metadata?.style !== style || !pack.bounds) return false;
    const [west, south, east, north] = pack.bounds;
    const [lon, lat] = view.center;
    return lon >= west && lon <= east && lat >= south && lat <= north &&
      Math.floor(view.zoom) >= (pack.metadata.minZoom ?? 0);
  }) ? 'covered' : 'uncovered';

  const toggle = () => {
    if (visible) {
      setVisible(false);
    } else {
      closeUtilityPanels();
      setVisible(true);
    }
  };

  const downloadPlaces = async (id: string, bounds: LngLatBounds) => {
    if (deletingPacks.current.has(id) || placeDownloads.current.has(id)) return;
    const controller = new AbortController();
    const setStatus = (status: PlaceDownloadStatus) => setPlaceStatuses(current => ({ ...current, [id]: status }));
    setStatus('downloading');
    const done = fetchOfflinePlacePages(bounds, controller.signal)
      .then(async pages => {
        if (controller.signal.aborted) return;
        await saveOfflinePlaces(id, pages);
        if (!controller.signal.aborted) {
          setStatus('ready');
          await refreshPacks();
        }
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        logError('offline:places:download', error);
        setStatus(error instanceof OfflinePlaceAreaTooLargeError ? 'too-large' : 'failed');
      })
      .finally(() => { placeDownloads.current.delete(id); });
    placeDownloads.current.set(id, { controller, done });
    await done;
  };

  const downloadPackPlaces = async (id: string) => {
    const pack = packs.find(item => item.id === id);
    if (pack?.resourceCount) await downloadPlaces(id, pack.bounds);
  };

  const downloadCurrentArea = async () => {
    if (downloadInProgress.current) return;
    const request = ++tileDownloadId.current;
    let completed = false;
    downloadInProgress.current = true;
    setDownloading(true);
    setDownloadError(null);
    setDownloadStatus(null);
    try {
      const area = await readArea();
      if (!area) throw new Error(translate('Could not read the current map view — try again.'));
      await downloadArea(
        area.bounds,
        area.minZoom,
        style,
        label.trim() || areaName(area.bounds),
        status => {
          if (request === tileDownloadId.current) setDownloadStatus(status);
          if (status.state !== 'complete' || completed) return;
          completed = true;
          if (request === tileDownloadId.current) {
            downloadInProgress.current = false;
            setDownloading(false);
            setDownloadError(null);
            setLabel('');
          }
          downloadPlaces(status.id, area.bounds);
          refreshPacks();
        },
        message => {
          if (request !== tileDownloadId.current || completed) return;
          downloadInProgress.current = false;
          setDownloadError(message);
          setDownloading(false);
        },
      );
    } catch (e) {
      if (request !== tileDownloadId.current || completed) return;
      downloadInProgress.current = false;
      logError('offline:download', e);
      setDownloadError(e instanceof Error ? e.message : 'Could not start download.');
      setDownloading(false);
    }
  };

  const deletePack = async (id: string) => {
    if (deletingPacks.current.has(id)) return;
    deletingPacks.current.add(id);
    try {
      // Let a write already in progress finish before removing its records.
      const pending = placeDownloads.current.get(id);
      pending?.controller.abort();
      await pending?.done;
      await deleteOfflinePack(id);
      await removeOfflinePlaces(id);
    } catch (error) {
      logError('offline:delete', error);
      setDownloadError(translate('Could not remove the downloaded area.'));
    } finally {
      setPlaceStatuses(current => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      await refreshPacks();
      deletingPacks.current.delete(id);
    }
  };

  return {
    visible,
    toggle,
    close: () => setVisible(false),
    label,
    suggestedLabel,
    setLabel,
    downloading,
    downloadStatus,
    downloadError,
    packs: packs.map(pack => ({ ...pack, placesStatus: placeStatuses[pack.id] ?? pack.placesStatus })),
    estimatedTiles,
    estimatedBytes,
    coverage,
    updateCoverage,
    updateEstimate,
    downloadCurrentArea,
    downloadPackPlaces,
    deletePack,
  };
}
