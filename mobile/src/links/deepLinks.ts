/**
 * belizemap:// deep links — what launcher shortcuts (and any other app!) can ask this app to do.
 * Any app on the phone can fire these, so the parser is deliberately tiny and strict:
 *   - screens only: search, directions (opens the panel), home, work, place/<id>;
 *   - a place is referenced by *id* only; the app looks it up in its own saved places and never
 *     trusts a name or coordinates from a link;
 *   - nothing here can start navigation, share a location, submit data or change settings.
 */

export type DeepLink =
  | { type: 'search' }
  | { type: 'directions' }
  | { type: 'home' }
  | { type: 'work' }
  | { type: 'place'; id: string };

const ID = /^[A-Za-z0-9:_.\-]{1,80}$/;

export function parseDeepLink(url: string | null | undefined): DeepLink | null {
  if (!url) return null;
  const m = /^belizemap:\/\/([a-z]+)(?:\/([^?#]*))?(?:[?#].*)?$/i.exec(url.trim());
  if (!m) return null;
  const host = m[1].toLowerCase();
  const rest = m[2];
  if (host === 'search' || host === 'directions' || host === 'home' || host === 'work') {
    return rest ? null : { type: host };
  }
  if (host === 'place' && rest) {
    let id: string;
    try {
      id = decodeURIComponent(rest);
    } catch {
      return null;
    }
    return ID.test(id) ? { type: 'place', id } : null;
  }
  return null;
}

export const placeLink = (id: string) => `belizemap://place/${encodeURIComponent(id)}`;
