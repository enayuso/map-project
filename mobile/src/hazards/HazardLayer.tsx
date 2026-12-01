import React, { useMemo } from 'react';
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import type { HazardReport } from './api';

type Props = {
  hazards: HazardReport[];
  onSelect: (hazard: HazardReport) => void;
};

export default function HazardLayer({ hazards, onSelect }: Props) {
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => ({
    type: 'FeatureCollection',
    features: hazards.map(hazard => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [hazard.lon, hazard.lat] },
      properties: { id: hazard.id },
    })),
  }), [hazards]);
  if (!data.features.length) return null;

  return (
    <GeoJSONSource
      id="road-hazards"
      data={data}
      onPress={event => {
        const id = event.nativeEvent?.features?.[0]?.properties?.id;
        const selected = hazards.find(hazard => hazard.id === id);
        if (selected) onSelect(selected);
      }}>
      <Layer
        id="road-hazard-points"
        type="circle"
        paint={{
          'circle-radius': 12,
          'circle-color': '#973d18',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#fff7ea',
        }}
      />
      <Layer
        id="road-hazard-labels"
        type="symbol"
        layout={{
          'text-field': '!',
          'text-font': ['Noto Sans Bold'],
          'text-size': 13,
          'text-allow-overlap': true,
        }}
        paint={{ 'text-color': '#fff7ea' }}
      />
    </GeoJSONSource>
  );
}
