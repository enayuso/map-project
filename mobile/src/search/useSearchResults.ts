import { useEffect, useState } from 'react';
import { searchAll, type SearchResult } from './api';

const DEBOUNCE_MS = 300;
type SearchState = {
  query: string;
  language: string;
  results: SearchResult[];
  status: 'loading' | 'ready' | 'downloaded' | 'error';
};

export function useSearchResults(query: string, language: string, open: boolean) {
  const [state, setState] = useState<SearchState | null>(null);

  useEffect(() => {
    setState(null);
    if (!open || query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const update = (results: SearchResult[], status: SearchState['status']) => {
        if (!controller.signal.aborted) setState({ query, language, results, status });
      };
      let fromDownload = false;
      searchAll(query, {
        signal: controller.signal,
        onResults: (results, source) => {
          fromDownload = source === 'downloaded';
          update(results, fromDownload ? 'downloaded' : 'loading');
        },
      })
        .then(results => update(results, fromDownload ? 'downloaded' : 'ready'))
        .catch(() => update([], 'error'));
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, language, open]);

  const current = open && state?.query === query && state.language === language ? state : null;
  return {
    results: current?.results ?? [],
    status: open && query.length >= 2 ? current?.status ?? 'loading' : 'idle',
  };
}
