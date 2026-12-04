import { useEffect, useRef, useState, type RefObject } from 'react';
import type { MapRef } from '@maplibre/maplibre-react-native';
import { logError } from '../errors/logger';
import { searchNearbyForMap, type SearchResult } from '../search/api';
import { haversineKm, type NearbyResult } from './categories';

type NearbyState = {
  category: string | null;
  results: NearbyResult[];
  downloaded: boolean;
  loading: boolean;
  failed: boolean;
};

const EMPTY: NearbyState = { category: null, results: [], downloaded: false, loading: false, failed: false };
const LOADING_INDICATOR_DELAY_MS = 300;

export function useNearbyPlaces(map: RefObject<MapRef | null>, radiusKm: number) {
  const [state, setState] = useState<NearbyState>(EMPTY);
  const [showIndicator, setShowIndicator] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => () => activeRequest.current?.abort(), []);

  const clear = () => {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setState(EMPTY);
  };

  const load = async (category: string) => {
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    const { signal } = request;
    setShowIndicator(false);
    const indicatorTimer = setTimeout(() => {
      if (!signal.aborted) setShowIndicator(true);
    }, LOADING_INDICATOR_DELAY_MS);
    setState(current => ({
      ...(current.category === category ? current : EMPTY),
      category, loading: true, failed: false,
    }));

    try {
      const center = await map.current?.getCenter();
      if (signal.aborted) return;
      if (!center) throw new Error('Could not read map center');
      const [lon, lat] = center;
      const reference = { lat, lon };
      const publish = (places: SearchResult[], downloaded: boolean, loading: boolean) => {
        if (signal.aborted) return;
        const results = places.map(place => ({ ...place, distanceKm: haversineKm(reference, place) }));
        setState(current => signal.aborted || !current.loading ? current : {
          category, results, downloaded, loading, failed: false,
        });
      };
      const result = await searchNearbyForMap(category, reference, radiusKm, {
        signal,
        onDownloaded: places => publish(places, true, true),
      });
      publish(result.places, result.downloaded, false);
    } catch (error) {
      if (!signal.aborted) {
        logError('category:nearby', error, { category });
        setState(current => signal.aborted ? current : { ...current, loading: false, failed: true });
      }
    } finally {
      clearTimeout(indicatorTimer);
      if (activeRequest.current === request) activeRequest.current = null;
    }
  };

  return { ...state, showLoading: state.loading && showIndicator, load, clear };
}
