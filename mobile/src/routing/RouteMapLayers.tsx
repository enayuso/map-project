import React, { useMemo } from 'react';
import { GeoJSONSource, Images, Layer } from '@maplibre/maplibre-react-native';
import type { LineLayerSpecification } from '@maplibre/maplibre-gl-style-spec';
import type { Costing, RouteResult } from './api';
import { ferrySections } from './ferrySections';

const arrows = { 'belizemap-route-arrow': require('./route-arrow.png') };
const round: LineLayerSpecification['layout'] = { 'line-cap': 'round', 'line-join': 'round' };

const colorByMode = {
  auto: { light: '#008388', dark: '#36c4c2' },
  pedestrian: { light: '#375dc6', dark: '#779cff' },
  bicycle: { light: '#724abb', dark: '#ac83f3' },
};

export default function RouteMapLayers({ route, alternatives, selectedIndex, scheme, satellite, costing }: {
  route: RouteResult | null;
  alternatives: RouteResult[];
  selectedIndex: number;
  scheme: 'light' | 'dark';
  satellite: boolean;
  costing: Costing;
}) {
  const ferry = useMemo(() => route ? ferrySections(route) : null, [route]);
  const darkMap = satellite || scheme === 'dark';
  return (
    <>
      {alternatives.map((alt, index) => index === selectedIndex ? null : (
        <GeoJSONSource key={`route-alt-${index}`} id={`route-alt-${index}`} data={alt.geometry}>
          <Layer id={`route-alt-casing-${index}`} type="line" layout={round}
            paint={{ 'line-color': darkMap ? '#18252b' : '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5, 14, 10, 18, 15] }} />
          <Layer id={`route-alt-line-${index}`} type="line" layout={round}
            paint={{ 'line-color': darkMap ? '#879ba9' : '#8597aa', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 3, 14, 6, 18, 10] }} />
        </GeoJSONSource>
      ))}
      {route && (
        <>
          <Images images={arrows} />
          <GeoJSONSource id="route" data={route.geometry}>
            <Layer id="route-casing" type="line" layout={round}
              paint={{ 'line-color': darkMap ? '#10262e' : '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 8, 14, 14, 18, 21] }} />
            <Layer id="route-line" type="line" layout={round}
              paint={{ 'line-color': colorByMode[costing][darkMap ? 'dark' : 'light'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5, 14, 10, 18, 16] }} />
          </GeoJSONSource>
          {!!ferry?.features.length && (
            <GeoJSONSource id="route-ferry" data={ferry}>
              <Layer id="route-ferry-line" type="line" layout={round}
                paint={{ 'line-color': darkMap ? '#a24fce' : '#8147ad', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5, 14, 10, 18, 16] }} />
            </GeoJSONSource>
          )}
          <Layer id="route-direction-arrows" type="symbol" source="route" minzoom={10} layout={{
            'symbol-placement': 'line',
            'symbol-spacing': 42,
            'icon-image': 'belizemap-route-arrow',
            'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.44, 14, 0.69, 18, 1],
            'icon-rotation-alignment': 'map',
            'icon-pitch-alignment': 'map',
            'icon-keep-upright': false,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          }} />
        </>
      )}
    </>
  );
}
