import { DEFAULT_CONFIG, type RemoteConfig } from './types';

type Plain = { [key: string]: unknown };

const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Overlays `incoming` onto `base`, keeping only keys `base` already knows and
 * only values of the same primitive type. A server document with an extra
 * key, a missing key or a wrongly-typed value therefore can't crash the app
 * or smuggle in anything unexpected — worst case the default stays.
 */
function overlay(base: Plain, incoming: unknown): Plain {
  if (!isPlain(incoming)) return base;
  const out: Plain = {};
  for (const key of Object.keys(base)) {
    const b = base[key];
    const i = incoming[key];
    if (isPlain(b)) out[key] = overlay(b, i);
    else if (i !== undefined && typeof i === typeof b) out[key] = i;
    else out[key] = b;
  }
  return out;
}

export function mergeConfig(incoming: unknown): RemoteConfig {
  return overlay(DEFAULT_CONFIG as unknown as Plain, incoming) as unknown as RemoteConfig;
}
