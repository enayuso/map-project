/**
 * Category-browse results as a clustered GeoJSON layer instead of one native <Marker> view per
 * place. MapLibre React Native's own docs warn that Android renders Marker as native views
 * (expensive in bulk) and recommend a GeoJSONSource + layers for many points, which also
 * gives clustering for free. Pins merge into numbered circles when zoomed out; tapping a
 * circle zooms in on it, tapping a dot opens that place.
 *
 * Plain circle/symbol layers only — no emoji in map text (the self-hosted glyph ranges don't
 * include them, and a wrong font once crashed offline downloads), and the count labels use
 * the same "Noto Sans Bold" the base styles already serve.
 */
import React, { useMemo, useRef, type RefObject } from 'react';
import { GeoJSONSource, Layer, type CameraRef, type GeoJSONSourceRef } from '@maplibre/maplibre-react-native';
import type { NearbyResult } from './categories';

type Props = {
  results: NearbyResult[];
  cameraRef: RefObject<CameraRef | null>;
  onSelect: (result: NearbyResult) => void;
  reduceMotion: boolean;
};

const COLOR = '#2f7d6c';

export default function CategoryLayer({ results, cameraRef, onSelect, reduceMotion }: Props) {
  const sourceRef = useRef<GeoJSONSourceRef>(null);

  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: results.map(r => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
        properties: { id: r.id },
      })),
    }),
    [results],
  );

  if (results.length === 0) return null;

  return (
    <GeoJSONSource
      ref={sourceRef}
      id="category-results"
      data={data}
      cluster
      clusterRadius={40}
      clusterMaxZoom={15}
      onPress={(e: any) => {
        const feature = e.nativeEvent?.features?.[0] as GeoJSON.Feature | undefined;
        const props = feature?.properties ?? {};
        if (props.cluster_id !== undefined) {
          const center = e.nativeEvent.lngLat as [number, number];
          sourceRef.current?.getClusterExpansionZoom(props.cluster_id as number).then(zoom => {
            cameraRef.current?.easeTo({ center, zoom: zoom + 0.5, duration: reduceMotion ? 0 : 300 });
          }).catch(() => {});
        } else if (props.id !== undefined) {
          const hit = results.find(r => r.id === props.id);
          if (hit) onSelect(hit);
        }
      }}>
      <Layer
        id="category-clusters"
        type="circle"
        filter={['has', 'point_count']}
        paint={{
          'circle-color': COLOR,
          'circle-opacity': 0.92,
          'circle-radius': ['step', ['get', 'point_count'], 14, 10, 18, 30, 22],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        }}
      />
      <Layer
        id="category-cluster-count"
        type="symbol"
        filter={['has', 'point_count']}
        layout={{
          'text-field': ['get', 'point_count_abbreviated'],
          'text-font': ['Noto Sans Bold'],
          'text-size': 12,
          'text-allow-overlap': true,
        }}
        paint={{ 'text-color': '#ffffff' }}
      />
      <Layer
        id="category-points"
        type="circle"
        filter={['!', ['has', 'point_count']]}
        paint={{
          'circle-color': COLOR,
          'circle-radius': 7,
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        }}
      />
    </GeoJSONSource>
  );
}
