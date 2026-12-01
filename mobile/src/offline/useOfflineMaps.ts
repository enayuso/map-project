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
import type { PackListItem } from './OfflineMapsPanel';
import { logError } from '../errors/logger';
import { translate } from '../i18n/translate';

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
  deletePack: (id: string) => Promise<void>;
};

function areaName([west, south, east, north]: LngLatBounds): string {
  const lat = (south + north) / 2;
  const lon = (west + east) / 2;
  if (Math.abs(lat - 17.4995) < 0.025 && Math.abs(lon + 88.19) < 0.025 && north - south < 0.15 && east - west < 0.15) {
    return translate('Belize City');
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
  const [packsLoaded, setPacksLoaded] = useState(false);
  const [suggestedLabel, setSuggestedLabel] = useState('');
  const [view, setView] = useState<{ center: LngLat; zoom: number } | null>(null);

  const [estimatedTiles, setEstimatedTiles] = useState<number | null>(null);
  const estimateRequest = useRef({ id: 0 });
  const packRefreshId = useRef(0);
  const downloadInProgress = useRef(false);
  const style: OfflineStyle = showSatellite ? 'hybrid' : 'basic';

  const refreshPacks = useCallback(async () => {
    const request = ++packRefreshId.current;
    try {
      const rawPacks = await listOfflinePacks();
      const items = await Promise.all(rawPacks.map(async pack => {
        const status = await pack.status();
        return {
          id: pack.id,
          bounds: pack.bounds,
          metadata: pack.metadata as PackMetadata,
          sizeBytes: status.completedResourceSize,
          tileCount: status.completedTileCount,
          resourceCount: status.state === 'complete' ? status.completedResourceCount : 0,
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

  const downloadCurrentArea = async () => {
    if (downloadInProgress.current) return;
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
          setDownloadStatus(status);
          if (status.state === 'complete') {
            downloadInProgress.current = false;
            setDownloading(false);
            setLabel('');
            refreshPacks();
          }
        },
        message => {
          downloadInProgress.current = false;
          setDownloadError(message);
          setDownloading(false);
        },
      );
    } catch (e) {
      downloadInProgress.current = false;
      logError('offline:download', e);
      setDownloadError(e instanceof Error ? e.message : 'Could not start download.');
      setDownloading(false);
    }
  };

  const deletePack = async (id: string) => {
    await deleteOfflinePack(id);
    refreshPacks();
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
    packs,
    estimatedTiles,
    estimatedBytes,
    coverage,
    updateCoverage,
    updateEstimate,
    downloadCurrentArea,
    deletePack,
  };
}
