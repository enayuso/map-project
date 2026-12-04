/**
 * Offline maps (Phase 5) — flagged back when Phase 5 was first scoped as
 * "cheap to add once Phase 1's tile pipeline exists, worth doing given
 * Belize's low-connectivity rural/dive-site areas," never picked up until
 * now. Uses MapLibre Native's own built-in OfflineManager/OfflinePack API
 * (confirmed real by reading the library's own source before building
 * anything, not assumed) rather than baking a separate MBTiles file
 * ourselves — it downloads and caches everything a style needs (tiles,
 * glyphs, sprites) for a bounded region, and — this is the key
 * simplification — once a pack covers the current view, MapLibre Native
 * transparently serves from that local cache whenever a live tile request
 * fails. No "am I offline, switch to local tiles" logic needed anywhere
 * in this app; that's entirely the native SDK's own job.
 *
 * The one real requirement this forced: OfflinePackCreateOptions.mapStyle
 * is a fetchable URL string, not the inline style JSON object <Map
 * mapStyle={basicStyle}> normally takes — so Martin (backend/martin-
 * config.yaml) now also publishes styles/*.json at /style/<name>, using
 * its own built-in style-source feature (confirmed via Martin's real docs,
 * not assumed) rather than standing up a separate static file server for
 * this one thing.
 */

import { OfflineManager, type OfflinePack, type OfflinePackProgressListener, type OfflinePackErrorListener, type LngLatBounds } from '@maplibre/maplibre-react-native';
import { MARTIN_URL } from '../config';
import { MAX_OFFLINE_ZOOM } from './estimate';
import type { OfflineDistrictId } from './districts';

// NOTE: 127.0.0.1 resolves to the host Mac from the iOS Simulator only —
// same caveat as every other *_URL constant in this app's src/*/api.ts
// files.

export type OfflineStyle = 'basic' | 'hybrid';

export function styleUrlFor(style: OfflineStyle): string {
  return `${MARTIN_URL}/style/${style}`;
}

export type PackMetadata = {
  label: string;
  style: OfflineStyle;
  createdAt: string;
  minZoom?: number;
  maxZoom?: number;
  districtId?: OfflineDistrictId;
};

export async function downloadArea(
  bounds: LngLatBounds,
  minZoom: number,
  style: OfflineStyle,
  label: string,
  onProgress: OfflinePackProgressListener,
  onError: OfflinePackErrorListener,
  { maxZoom = MAX_OFFLINE_ZOOM, districtId }: { maxZoom?: number; districtId?: OfflineDistrictId } = {},
): Promise<OfflinePack> {
  const metadata: PackMetadata = { label, style, createdAt: new Date().toISOString(), minZoom, maxZoom, districtId };
  return OfflineManager.createPack(
    {
      mapStyle: styleUrlFor(style),
      bounds,
      minZoom,
      maxZoom,
      metadata,
    },
    onProgress,
    onError,
  );
}

export async function resumeArea(
  id: string,
  onProgress: OfflinePackProgressListener,
  onError: OfflinePackErrorListener,
  shouldContinue: () => boolean,
): Promise<OfflinePack> {
  const pack = await OfflineManager.getPack(id);
  if (!shouldContinue()) return pack;
  const status = await pack.status();
  if (!shouldContinue()) return pack;
  onProgress(pack, status);
  if (status.state === 'complete') return pack;

  try {
    await OfflineManager.addListener(id, onProgress, onError);
    // Android's observer registration can start the pack and report an error.
    if (shouldContinue()) await pack.resume();
    return pack;
  } catch (error) {
    OfflineManager.removeListener(id);
    throw error;
  }
}

export function stopWatchingArea(id: string): void {
  OfflineManager.removeListener(id);
}

export async function pauseArea(pack: OfflinePack): Promise<void> {
  stopWatchingArea(pack.id);
  await pack.pause();
}

export async function listOfflinePacks(): Promise<OfflinePack[]> {
  return OfflineManager.getPacks();
}

export async function deleteOfflinePack(id: string): Promise<void> {
  return OfflineManager.deletePack(id);
}
