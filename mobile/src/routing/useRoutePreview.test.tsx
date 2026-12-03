import React, { useState } from 'react';
import { Modal } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { fetchRoutes, type LatLon, type RouteOptions, type RouteResult } from './api';
import RoutePanel from './RoutePanel';
import { useRoutePreview } from './useRoutePreview';

jest.mock('./api', () => ({ fetchRoutes: jest.fn() }));
const routes = jest.mocked(fetchRoutes);

const origin = { lat: 17.4995, lon: -88.1962 };
const belmopan = { lat: 17.251, lon: -88.759 };
const sanIgnacio = { lat: 17.156, lon: -89.067 };
const route = (destination: LatLon): RouteResult => ({
  distanceKm: 1, durationMin: 1, hasFerry: false,
  geometry: { type: 'LineString', coordinates: [[origin.lon, origin.lat], [destination.lon, destination.lat]] },
  maneuvers: [], encodedShape: '',
});

beforeEach(() => routes.mockReset());

it('uses only the latest route for results, camera callbacks and loading state', async () => {
  const calls: { resolve: (value: RouteResult[]) => void; options?: RouteOptions }[] = [];
  routes.mockImplementation((_origin, _destination, _mode, options) =>
    new Promise(resolve => calls.push({ resolve, options })));
  const onRoutes = jest.fn();
  let state!: ReturnType<typeof useRoutePreview>;
  let view!: ReactTestRenderer;

  function Directions({ destination }: { destination: LatLon }) {
    state = useRoutePreview({
      origin, destination, onRoutes, enabled: true, costing: 'auto',
      language: 'en-US', preferPaved: false, alternatives: false,
    });
    return null;
  }

  try {
    await act(async () => { view = create(<Directions destination={belmopan} />); });
    await act(async () => { view.update(<Directions destination={sanIgnacio} />); });
    expect(calls[0].options?.signal?.aborted).toBe(true);

    await act(async () => { calls[0].resolve([route(belmopan)]); });
    expect(state.loading).toBe(true);
    expect(onRoutes).not.toHaveBeenCalledWith([route(belmopan)]);

    await act(async () => { calls[1].resolve([route(sanIgnacio)]); });
    expect(state.loading).toBe(false);
    expect(onRoutes).toHaveBeenLastCalledWith([route(sanIgnacio)]);
  } finally {
    await act(async () => view?.unmount());
  }
});

it('clears the previous route when a directions field is emptied', async () => {
  const onRoutes = jest.fn();
  routes.mockResolvedValueOnce([route(belmopan)]);
  function Directions({ destination }: { destination: LatLon | null }) {
    useRoutePreview({ origin, destination, onRoutes, enabled: true, costing: 'auto',
      language: 'en-US', preferPaved: false, alternatives: false });
    return null;
  }
  let view: ReactTestRenderer | undefined;
  try {
    await act(async () => { view = create(<Directions destination={belmopan} />); });
    expect(onRoutes).toHaveBeenLastCalledWith([route(belmopan)]);
    await act(async () => view?.update(<Directions destination={null} />));
    expect(onRoutes).toHaveBeenLastCalledWith([]);
  } finally {
    await act(async () => view?.unmount());
  }
});

it('retries the same Belize City directions from the panel after losing the connection', async () => {
  const cityOrigin = { lat: 17.496142, lon: -88.197593 };
  const cityDestination = { lat: 17.510000, lon: -88.190020 };
  let restore!: (value: RouteResult[]) => void;
  routes.mockRejectedValueOnce(new TypeError('Network request failed'));
  routes.mockImplementationOnce(() => new Promise(resolve => { restore = resolve; }));
  let view!: ReactTestRenderer;
  const noop = () => {};

  function Directions() {
    const [results, setResults] = useState<RouteResult[]>([]);
    const { error, loading, retry } = useRoutePreview({
      origin: cityOrigin, destination: cityDestination, enabled: true, costing: 'auto',
      language: 'es-ES', preferPaved: true, alternatives: true, onRoutes: setResults,
    });
    return (
      <RoutePanel visible loading={loading} error={error} onRetry={retry} route={results[0] ?? null}
        costing="auto" onChangeCosting={noop} preferPaved onTogglePreferPaved={noop}
        onClear={noop} onStartNavigation={noop} onSearchAlongRoute={noop} />
    );
  }

  const button = (label: string) => view.root.findAll(node =>
    node.props.accessibilityLabel === label && typeof node.props.onPress === 'function',
  )[0];

  try {
    await act(async () => { view = create(<Directions />); });
    expect(button('Start navigation')).toBeUndefined();
    expect(button('Retry route')).toBeDefined();

    await act(async () => { button('Retry route')?.props.onPress(); });
    expect(button('Retry route')).toBeUndefined();
    expect(button('Start navigation')).toBeUndefined();
    expect(routes).toHaveBeenCalledTimes(2);
    expect(routes).toHaveBeenNthCalledWith(2, cityOrigin, cityDestination, 'auto', {
      preferPaved: true, language: 'es-ES', alternates: 2, signal: expect.any(AbortSignal),
    });
    expect(routes.mock.calls[1][3]?.signal).not.toBe(routes.mock.calls[0][3]?.signal);

    await act(async () => { restore([route(cityDestination)]); });
    expect(button('Retry route')).toBeUndefined();
    expect(button('Start navigation')).toBeDefined();
    expect(view.root.findAllByType(Modal)).toHaveLength(0);
  } finally {
    await act(async () => view?.unmount());
  }
});
