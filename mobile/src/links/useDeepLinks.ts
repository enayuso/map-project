import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import { parseDeepLink, type DeepLink } from './deepLinks';

/**
 * Delivers belizemap:// links to `handle`: the one that launched the app (cold start) and any that
 * arrive while it is running (launcher shortcuts via MainActivity's singleTask onNewIntent).
 * `handle` is kept in a ref so the subscription never needs re-creating.
 */
export function useDeepLinks(handle: (link: DeepLink) => void): void {
  const ref = useRef(handle);
  ref.current = handle;
  useEffect(() => {
    const deliver = (url: string | null | undefined) => {
      const link = parseDeepLink(url);
      if (link) ref.current(link);
    };
    Linking.getInitialURL().then(deliver).catch(() => {});
    const sub = Linking.addEventListener('url', e => deliver(e.url));
    return () => sub.remove();
  }, []);
}
