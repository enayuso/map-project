import React, { useMemo } from 'react';
import { GeoJSONSource, Images, Layer } from '@maplibre/maplibre-react-native';
import type { LineLayerSpecification } from '@maplibre/maplibre-gl-style-spec';
import type { Costing, RouteResult } from './api';
import { ferrySections } from './ferrySections';
import { splitRouteForDisplay, type RouteDisplayProgress } from './routeDisplay';

const arrows = { 'belizemap-route-arrow': require('./route-arrow.png') };
const round: LineLayerSpecification['layout'] = { 'line-cap': 'round', 'line-join': 'round' };

const colorByMode = {
  auto: { light: '#008388', dark: '#36c4c2' },
  pedestrian: { light: '#375dc6', dark: '#779cff' },
  bicycle: { light: '#724abb', dark: '#ac83f3' },
};

export default function RouteMapLayers({ route, alternatives, selectedIndex, scheme, satellite, costing, progress }: {
  route: RouteResult | null;
  alternatives: RouteResult[];
  selectedIndex: number;
  scheme: 'light' | 'dark';
  satellite: boolean;
  costing: Costing;
  progress?: RouteDisplayProgress | null;
}) {
  const geometry = progress?.geometry;
  const exact = progress?.alongM ?? 0;
  // Route styling moves in 12 m increments to avoid serializing GeoJSON on every GPS update.
  const distance = geometry && exact >= geometry.totalM ? geometry.totalM : Math.floor(exact / 12) * 12;
  const split = useMemo(() => geometry && distance > 0 ? splitRouteForDisplay(geometry, distance) : null, [geometry, distance]);
  const remaining = split ? split.remaining : route?.geometry;
  const ferry = useMemo(() => route && remaining ? ferrySections(route, split?.cut) : null, [route, remaining, split]);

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
          </GeoJSONSource>
          {split?.completed && (
            <GeoJSONSource id="route-completed" data={split.completed}>
              <Layer id="route-completed-line" type="line" layout={round}
                paint={{ 'line-color': darkMap ? '#647883' : '#8d9da2', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5, 14, 10, 18, 16] }} />
            </GeoJSONSource>
          )}
          {remaining && (
            <GeoJSONSource id="route-ahead" data={remaining}>
              <Layer id="route-line" type="line" layout={round}
                paint={{ 'line-color': colorByMode[costing][darkMap ? 'dark' : 'light'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5, 14, 10, 18, 16] }} />
            </GeoJSONSource>
          )}
          {!!ferry?.features.length && (
            <GeoJSONSource id="route-ferry" data={ferry}>
              <Layer id="route-ferry-line" type="line" layout={round}
                paint={{ 'line-color': darkMap ? '#a24fce' : '#8147ad', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 5, 14, 10, 18, 16] }} />
            </GeoJSONSource>
          )}
          {remaining && <Layer id="route-direction-arrows" type="symbol" source="route-ahead" minzoom={10} layout={{
            'symbol-placement': 'line',
            'symbol-spacing': 42,
            'icon-image': 'belizemap-route-arrow',
            'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.44, 14, 0.69, 18, 1],
            'icon-rotation-alignment': 'map',
            'icon-pitch-alignment': 'map',
            'icon-keep-upright': false,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          }} />}
        </>
      )}
    </>
  );
}
