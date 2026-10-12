/**
 * Where "nearby" is, for things that need a reference point but sit outside
 * React state (currently: recovering a *short* Plus Code typed into search —
 * see src/pluscodes). App.tsx updates this whenever the map settles.
 */
import { DEFAULT_REFERENCE, type LatLon } from '../pluscodes/pluscodes';

let reference: LatLon = DEFAULT_REFERENCE;

export function setSearchReference(next: LatLon) {
  reference = next;
}

export function getSearchReference(): LatLon {
  return reference;
}
