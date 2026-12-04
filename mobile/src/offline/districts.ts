import type { LngLatBounds } from '@maplibre/maplibre-react-native';

// Rectangular download coverage derived from geoBoundaries BLZ ADM1 (districts),
// boundary ID BLZ-ADM1-66346737. Minima round down and maxima round up to 4 decimal
// places. Source: geoBoundaries and Golbez's district map on Wikimedia Commons,
// under CC BY 2.5 Generic.
export const DISTRICT_SOURCE_URL = 'https://www.geoboundaries.org/api/current/gbOpen/BLZ/ADM1/';
export const DISTRICT_LICENSE_URL = 'https://creativecommons.org/licenses/by/2.5/';

export const OFFLINE_DISTRICTS = {
  'BZ-CZL': { name: 'Corozal', bounds: [-88.6082, 17.9524, -88.0877, 18.4945] },
  'BZ-OW': { name: 'Orange Walk', bounds: [-89.1614, 17.3289, -88.2948, 18.2417] },
  'BZ-BZ': { name: 'Belize District', bounds: [-88.6484, 17.1007, -87.7598, 18.1867] },
  'BZ-CY': { name: 'Cayo', bounds: [-89.1977, 16.3985, -88.5421, 17.4972] },
  'BZ-SC': { name: 'Stann Creek', bounds: [-88.7823, 16.5075, -88.2190, 17.1214] },
  'BZ-TOL': { name: 'Toledo', bounds: [-89.2272, 15.8854, -88.3813, 16.6956] },
} satisfies Record<string, { name: string; bounds: LngLatBounds }>;

export type OfflineDistrictId = keyof typeof OFFLINE_DISTRICTS;
export const OFFLINE_DISTRICT_IDS = Object.keys(OFFLINE_DISTRICTS) as OfflineDistrictId[];
export type OfflineSelection = OfflineDistrictId | 'custom' | null;
