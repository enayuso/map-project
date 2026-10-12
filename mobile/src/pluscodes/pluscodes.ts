/**
 * Plus Codes (Open Location Code) — a free, offline, Apache-2.0 backup
 * address system. Belize's street addressing is thin (see docs/research/
 * 06-pilot-region-data-audit.md: ~13% of Belize City buildings carry an
 * address), so any point on the map can be given a short, shareable,
 * precise code, and a code someone texts you can be pasted into search.
 * Uses Google's official `open-location-code` package; see
 * docs/research/16-next-features-2026-10.md.
 */
import { OpenLocationCode } from 'open-location-code';

const olc = new OpenLocationCode();

// Belize City — fallback reference for recovering a *short* code (one with
// its first 4 characters dropped) when nothing better is known. Short codes
// recover to the nearest full code, so the reference only has to be within
// ~50 km of the true spot; callers should pass the map center when they can.
export const DEFAULT_REFERENCE = { lat: 17.4995, lon: -88.19 };

export type LatLon = { lat: number; lon: number };

/** Full 11-character code (about 3 m x 3 m) for a point, e.g. "76MQ4RFJ+XC". */
export function encodePlusCode(lat: number, lon: number): string {
  return olc.encode(lat, lon, 11);
}

/** The compact form shown next to a place name: the first 4 characters are
 * dropped (they only locate a ~100 km square), e.g. "4RFJ+XC4". The full code
 * is recovered from a nearby reference (map center / user position). */
export function shortPlusCode(lat: number, lon: number): string {
  return encodePlusCode(lat, lon).slice(4);
}

export type ParsedPlusCode = { code: string; lat: number; lon: number };

// "4RFJ+XC", "76MQ4RFJ+XC", optionally followed by a locality ("4RFJ+XC Belize City").
const CODE_TOKEN = /^\s*([23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3})(?:\s+.*)?$/i;

/**
 * If `query` is a Plus Code (full, or short + optional locality text), returns
 * the full code and its center point; otherwise null — so ordinary searches
 * like "Cafe" never get hijacked. Short codes recover relative to `reference`.
 */
export function parsePlusCodeQuery(query: string, reference: LatLon = DEFAULT_REFERENCE): ParsedPlusCode | null {
  const m = CODE_TOKEN.exec(query);
  if (!m) return null;
  let code = m[1].toUpperCase();
  try {
    if (olc.isShort(code)) code = olc.recoverNearest(code, reference.lat, reference.lon);
    if (!olc.isFull(code)) return null;
    const area = olc.decode(code);
    return { code, lat: area.latitudeCenter, lon: area.longitudeCenter };
  } catch {
    return null;
  }
}
