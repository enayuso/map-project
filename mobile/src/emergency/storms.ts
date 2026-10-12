/**
 * Active Atlantic storms from the National Hurricane Center's public feed
 * (https://www.nhc.noaa.gov/CurrentStorms.json — US-government data, no key). Only informational:
 * Belize's own watches and warnings come from NEMO and the National Meteorological Service, and the
 * panel says so. Pure parsing lives here so it can be tested without the network.
 */
export const NHC_STORMS_URL = 'https://www.nhc.noaa.gov/CurrentStorms.json';

// Belize City, for a rough "how far away" figure.
const BELIZE_REF = { lat: 17.5, lon: -88.2 };

export type Storm = {
  id: string;
  name: string;
  classification: string;
  windMph: number;
  distanceKm: number;
  movementDir: number | null;
  movementMph: number | null;
  updatedAt: string;
  advisoryUrl: string | null;
};

const KT_TO_MPH = 1.15078;
const KM_PER_DEG = 111.2;

function distanceKm(lat: number, lon: number): number {
  const dLat = (lat - BELIZE_REF.lat) * KM_PER_DEG;
  const dLon = (lon - BELIZE_REF.lon) * KM_PER_DEG * Math.cos(((lat + BELIZE_REF.lat) / 2) * (Math.PI / 180));
  return Math.sqrt(dLat * dLat + dLon * dLon);
}

/** Atlantic basin ("al…" ids) only: eastern Pacific storms say nothing about Belize. */
export function parseStorms(json: unknown): Storm[] {
  const list = (json as { activeStorms?: unknown })?.activeStorms;
  if (!Array.isArray(list)) return [];
  const out: Storm[] = [];
  for (const s of list as Record<string, any>[]) {
    if (typeof s?.id !== 'string' || !s.id.toLowerCase().startsWith('al')) continue;
    const lat = Number(s.latitudeNumeric);
    const lon = Number(s.longitudeNumeric);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const kt = Number(s.intensity);
    out.push({
      id: s.id,
      name: String(s.name ?? ''),
      classification: String(s.classification ?? ''),
      windMph: Number.isFinite(kt) ? Math.round(kt * KT_TO_MPH) : 0,
      distanceKm: Math.round(distanceKm(lat, lon)),
      movementDir: Number.isFinite(Number(s.movementDir)) ? Number(s.movementDir) : null,
      movementMph: Number.isFinite(Number(s.movementSpeed)) ? Math.round(Number(s.movementSpeed) * KT_TO_MPH) : null,
      updatedAt: String(s.lastUpdate ?? ''),
      advisoryUrl: typeof s.publicAdvisory?.url === 'string' ? s.publicAdvisory.url : null,
    });
  }
  return out.sort((a, b) => a.distanceKm - b.distanceKm);
}

const CLASS_LABELS: Record<string, string> = {
  TD: 'Tropical depression',
  TS: 'Tropical storm',
  HU: 'Hurricane',
  STD: 'Subtropical depression',
  STS: 'Subtropical storm',
  PTC: 'Potential tropical cyclone',
  PC: 'Post-tropical cyclone',
  EX: 'Post-tropical cyclone',
  LO: 'Low pressure area',
};

/** English label (the caller passes it through t()); unknown codes fall back to the raw code. */
export function classificationLabel(code: string): string {
  return CLASS_LABELS[code] ?? code;
}

export async function fetchActiveStorms(): Promise<Storm[]> {
  const res = await fetch(NHC_STORMS_URL);
  if (!res.ok) throw new Error(`NHC fetch failed (${res.status})`);
  return parseStorms(await res.json());
}
