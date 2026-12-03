import { useCallback, useEffect, useState } from 'react';
import { searchAll, type SearchResult } from './api';

const DEBOUNCE_MS = 300;
type SearchState = {
  query: string;
  language: string;
  attempt: number;
  results: SearchResult[];
  status: 'loading' | 'ready' | 'downloaded' | 'error';
  settled: boolean;
};

export function useSearchResults(query: string, language: string, open: boolean) {
  const [state, setState] = useState<SearchState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(previous => previous + 1), []);

  useEffect(() => {
    setState(null);
    if (!open || query.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const update = (results: SearchResult[], status: SearchState['status'], settled: boolean) => {
        if (!controller.signal.aborted) setState({ query, language, attempt, results, status, settled });
      };
      let fromDownload = false;
      searchAll(query, {
        signal: controller.signal,
        onResults: (results, source) => {
          fromDownload = source === 'downloaded';
          update(results, fromDownload ? 'downloaded' : 'loading', false);
        },
      })
        .then(results => update(results, fromDownload ? 'downloaded' : 'ready', true))
        .catch(() => update([], 'error', true));
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, language, open, attempt]);

  const current = open && state?.query === query && state.language === language && state.attempt === attempt
    ? state : null;
  return {
    results: current?.results ?? [],
    status: open && query.length >= 2 ? current?.status ?? 'loading' : 'idle',
    canRetry: current?.settled === true && (current.status === 'error' || current.status === 'downloaded'),
    retry,
  };
}
