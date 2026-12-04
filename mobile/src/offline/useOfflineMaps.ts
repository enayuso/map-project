/**
 * State + handlers for the offline-maps utility panel. See api.ts's own
 * header comment for why this is a thin download-management UI over
 * MapLibre Native's own built-in offline pack system, not custom online/
 * offline-switching logic. Extracted out of App.tsx — see
 * src/errors/useErrorLog.ts's header comment for why these utility-panel
 * features are being pulled into their own hooks.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { LngLat, LngLatBounds, MapRef, OfflinePack, OfflinePackStatus, OfflinePackProgressListener, OfflinePackErrorListener } from '@maplibre/maplibre-react-native';
import { deleteOfflinePack, downloadArea, listOfflinePacks, pauseArea, resumeArea, stopWatchingArea, type OfflineStyle, type PackMetadata } from './api';
import { estimateTileCount, DISTRICT_OFFLINE_ZOOM, MAX_CUSTOM_OFFLINE_TILES, MAX_OFFLINE_ZOOM } from './estimate';
import { OFFLINE_DISTRICTS, type OfflineSelection } from './districts';
import type { PackListItem, PlaceDownloadStatus } from './OfflineMapsPanel';
import { logError } from '../errors/logger';
import { translate } from '../i18n/translate';
import { fetchOfflinePlacePages, OfflinePlaceAreaTooLargeError } from '../search/api';
import { getOfflinePlaceDownload, removeOfflinePlaces, saveOfflinePlaces } from './places';

const TILE_STATUS_INTERVAL_MS = 2500;

type TileDownload = {
  packId?: string;
  cancel: () => void;
  pause: () => Promise<void>;
};

export type UseOfflineMaps = {
  visible: boolean;
  toggle: () => void;
  close: () => void;
  selection: OfflineSelection;
  selectArea: (selection: OfflineSelection) => void;
  style: OfflineStyle;
  label: string;
  suggestedLabel: string;
  setLabel: (label: string) => void;
  downloading: boolean;
  downloadStatus: OfflinePackStatus | null;
  downloadError: string | null;
  packs: PackListItem[];
  estimatedTiles: number | null;
  estimatedBytes: number | null;
  coverage: 'unknown' | 'covered' | 'uncovered' | 'zoom-out';
  updateCoverage: (center: LngLat, zoom: number) => void;
  updateEstimate: () => void;
  downloadSelectedArea: () => Promise<void>;
  pauseDownload: () => Promise<void>;
  resumePack: (id: string) => Promise<void>;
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
  const [selection, setSelection] = useState<OfflineSelection>(null);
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
  const tileDownload = useRef<TileDownload | null>(null);
  const placeDownloads = useRef(new Map<string, { controller: AbortController; done: Promise<void> }>());
  const deletingPacks = useRef(new Set<string>());
  const style: OfflineStyle = showSatellite ? 'hybrid' : 'basic';
  const districtId = selection === 'custom' ? null : selection;
  const district = districtId ? OFFLINE_DISTRICTS[districtId] : null;
  const districtMinZoom = Math.min(Math.ceil(minZoom), DISTRICT_OFFLINE_ZOOM);

  useEffect(() => () => {
    tileDownload.current?.cancel();
    tileDownload.current = null;
  }, []);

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
    if (!visible || selection !== 'custom') return;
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
  }, [visible, selection, readArea, style]);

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

  const tilesForSelection = district ? estimateTileCount(district.bounds, districtMinZoom, style, DISTRICT_OFFLINE_ZOOM)
    : selection === 'custom' ? estimatedTiles : null;
  // District packs stop at a different zoom and can contain much less dense
  // tiles than past custom downloads. Show their reproducible tile estimate.
  const comparablePacks = selection === 'custom' ? packs.filter(pack => !pack.metadata?.districtId &&
    pack.metadata?.style === style && pack.resourceCount > 0 && pack.tileCount > 0) : [];
  const estimatedBytes = tilesForSelection && comparablePacks.length
    ? Math.round(tilesForSelection * comparablePacks.reduce((sum, pack) => sum + pack.sizeBytes, 0) /
      comparablePacks.reduce((sum, pack) => sum + pack.tileCount, 0))
    : null;

  const packsAtCenter = !checkCoverage || !packsLoaded || !view ? null : packs.filter(pack => {
    if (!pack.resourceCount || pack.metadata?.style !== style || !pack.bounds) return false;
    const [west, south, east, north] = pack.bounds;
    const [lon, lat] = view.center;
    return lon >= west && lon <= east && lat >= south && lat <= north &&
      Math.floor(view.zoom) >= (pack.metadata.minZoom ?? 0);
  });
  const coverage = !packsAtCenter || !view ? 'unknown'
    : !packsAtCenter.length ? 'uncovered'
      : packsAtCenter.some(pack => pack.metadata.maxZoom === undefined ||
        Math.min(MAX_OFFLINE_ZOOM, Math.floor(view.zoom)) <= pack.metadata.maxZoom)
        ? 'covered' : 'zoom-out';

  const selectArea = (next: OfflineSelection) => {
    if (tileDownload.current || selection === next) return;
    setEstimatedTiles(null);
    setSuggestedLabel('');
    setDownloadError(null);
    setSelection(next);
  };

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

  const runTileDownload = async (start: (
    progress: OfflinePackProgressListener, error: OfflinePackErrorListener, shouldContinue: () => boolean,
  ) => Promise<OfflinePack | undefined>, packId?: string) => {
    if (tileDownload.current) return;
    setDownloading(true);
    setDownloadError(null);
    setDownloadStatus(null);
    let finished = false;
    let cancelled = false;
    let activePack: OfflinePack | undefined;
    let statusTimer: ReturnType<typeof setTimeout> | undefined;
    let resourceCount: number | undefined;
    const finish = () => {
      if (finished) return false;
      finished = true;
      clearTimeout(statusTimer);
      return true;
    };
    const cancel = () => {
      cancelled = true;
      if (finish() && activePack) stopWatchingArea(activePack.id);
    };
    const release = () => {
      if (tileDownload.current !== operation) return;
      tileDownload.current = null;
      setDownloading(false);
    };
    const halt = async (message: string | null, pack?: OfflinePack) => {
      if (!finish()) return;
      setDownloadError(message);
      if (pack) {
        try {
          await pauseArea(pack);
        } catch (error) {
          logError('offline:pause', error);
          if (!cancelled && !message) setDownloadError(translate('Could not pause the download.'));
        }
      }
      if (cancelled) return;
      await refreshPacks();
      release();
    };
    const operation: TileDownload = {
      packId,
      cancel,
      pause: async () => {
        if (activePack) await halt(null, activePack);
      },
    };
    tileDownload.current = operation;
    const progress: OfflinePackProgressListener = (pack, status) => {
      if (finished) return;
      activePack = pack;
      operation.packId = pack.id;
      setDownloadStatus(status);
      if (status.state === 'complete') {
        finish();
        setDownloadError(null);
        release();
        void downloadPlaces(pack.id, pack.bounds);
        void refreshPacks();
        return;
      }
      if (resourceCount !== undefined && status.completedResourceCount > resourceCount) setDownloadError(null);
      resourceCount = status.completedResourceCount;
    };
    const reconcile = async (pack: OfflinePack) => {
      if (finished) return;
      try {
        const status = await pack.status();
        if (finished) return;
        // A native observer may drop a completion event for an already cached pack.
        if (status.state === 'complete') stopWatchingArea(pack.id);
        progress(pack, status);
        if (!finished) statusTimer = setTimeout(() => { void reconcile(pack); }, TILE_STATUS_INTERVAL_MS);
      } catch (error) {
        if (!finished) logError('offline:download:status', error);
        await halt(translate('Could not check download progress.'), pack);
      }
    };
    try {
      const pack = await start(progress, (observedPack, error) => {
        if (finished) return;
        if (/^(?:Mapbox )?Tile limit exceeded\b/i.test(error.message)) {
          void halt(error.message, observedPack);
          return;
        }
        // MapLibre retries resource errors with backoff or when the network returns.
        setDownloadError(translate('Download interrupted. Waiting to retry…'));
      }, () => !finished);
      if (!pack) return;
      if (cancelled) {
        stopWatchingArea(pack.id);
        return;
      }
      if (!finished) {
        activePack = pack;
        operation.packId = pack.id;
        await reconcile(pack);
      }
    } catch (error) {
      if (!finished) logError('offline:download', error);
      await halt(error instanceof Error ? error.message : translate('Could not start download.'), activePack);
    }
  };

  const downloadSelectedArea = async () => {
    if (!selection) return;
    await runTileDownload(async (progress, error, shouldContinue) => {
      if (district && districtId) {
        // Check the native list under the operation lock, even if a completed
        // download hasn't appeared in React state yet.
        const currentPacks = await listOfflinePacks();
        if (!shouldContinue()) return;
        const existing = currentPacks.some(pack => {
          const metadata = pack.metadata as PackMetadata | undefined;
          return metadata?.districtId === districtId && metadata.style === style;
        });
        if (existing) throw new Error(translate('This district is already in your downloads.'));
        return downloadArea(district.bounds, districtMinZoom, style, district.name, progress, error, {
          maxZoom: DISTRICT_OFFLINE_ZOOM, districtId,
        });
      }

      const area = await readArea();
      if (!shouldContinue()) return;
      const count = area ? estimateTileCount(area.bounds, area.minZoom, style) : 0;
      if (!area || !count) throw new Error(translate('Could not read the current map view — try again.'));
      if (count > MAX_CUSTOM_OFFLINE_TILES) throw new Error(translate('Zoom in to download a smaller area.'));
      const pack = await downloadArea(area.bounds, area.minZoom, style, label.trim() || areaName(area.bounds), progress, error);
      setLabel('');
      return pack;
    });
  };

  const pauseDownload = async () => {
    await tileDownload.current?.pause();
  };

  const resumePack = async (id: string) => {
    if (deletingPacks.current.has(id)) return;
    await runTileDownload((progress, error, shouldContinue) => resumeArea(id, progress, error, shouldContinue), id);
  };

  const deletePack = async (id: string) => {
    if (deletingPacks.current.has(id) || tileDownload.current?.packId === id) return;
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
    selection,
    selectArea,
    style,
    label,
    suggestedLabel,
    setLabel,
    downloading,
    downloadStatus,
    downloadError,
    packs: packs.map(pack => ({ ...pack, placesStatus: placeStatuses[pack.id] ?? pack.placesStatus })),
    estimatedTiles: tilesForSelection,
    estimatedBytes,
    coverage,
    updateCoverage,
    updateEstimate,
    downloadSelectedArea,
    pauseDownload,
    resumePack,
    downloadPackPlaces,
    deletePack,
  };
}
