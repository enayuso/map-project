import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { searchAll, type SearchResult } from './api';
import { useSearchResults } from './useSearchResults';

jest.mock('./api', () => ({ searchAll: jest.fn() }));
const search = jest.mocked(searchAll);

const place = (name: string): SearchResult => ({
  id: name, name, kind: 'place', subtitle: 'Belize', lat: 17.5, lon: -88.2,
});

it('shows partial results and ignores a response from a superseded query', async () => {
  jest.useFakeTimers();
  const calls: Array<{ resolve: (value: SearchResult[]) => void; options: Parameters<typeof searchAll>[1] }> = [];
  search.mockImplementation((_query, options) => new Promise(resolve => calls.push({ options, resolve })));
  let current!: ReturnType<typeof useSearchResults>;
  let view!: ReactTestRenderer;

  function Search({ query }: { query: string }) {
    current = useSearchResults(query, 'en', true);
    return null;
  }

  try {
    await act(async () => { view = create(<Search query="San" />); });
    await act(async () => { jest.advanceTimersByTime(300); });
    await act(async () => { view.update(<Search query="San Ignacio" />); });
    expect(calls[0].options?.signal?.aborted).toBe(true);
    await act(async () => { jest.advanceTimersByTime(300); });
    const expected = [place('San Ignacio')];

    await act(async () => { calls[1].options?.onResults?.(expected); });
    expect(current).toEqual({ results: expected, status: 'loading' });
    await act(async () => { calls[1].resolve(expected); });
    await act(async () => {
      calls[0].options?.onResults?.([place('San Pedro')]);
      calls[0].resolve([place('San Pedro')]);
    });
    expect(current).toEqual({ results: expected, status: 'ready' });
  } finally {
    await act(async () => view?.unmount());
    jest.useRealTimers();
  }
});
