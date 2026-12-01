import { SHARING_URL } from '../config';


export type FerryStop = { name: string; lat: number; lon: number };

export type FerryOperator = {
  name: string;
  url: string | null;
  phone: string | null;
  contactNote?: string;
};

export type SampleDeparture = { from: string; times: string[]; operator?: string };

export type FerryRoute = {
  id: string;
  name: string;
  isInternational: boolean;
  stops: FerryStop[];
  operators: FerryOperator[];
  notes: string;
  notesEs?: string;
  sampleDepartures: SampleDeparture[];
  lastVerifiedAt: string;
};

export function scheduleNeedsVerification(verifiedAt: string, now = Date.now()): boolean {
  const verified = Date.parse(verifiedAt);
  // Recheck published times at least once every 60 days.
  return !Number.isFinite(verified) || verified > now || now - verified >= 60 * 86400000;
}

export async function fetchFerryRoutes(): Promise<FerryRoute[]> {
  const res = await fetch(`${SHARING_URL}/ferry-routes`);
  if (!res.ok) throw new Error(`Ferry routes fetch failed (${res.status})`);
  const body = await res.json();
  return body.routes;
}
