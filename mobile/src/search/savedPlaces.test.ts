import type { SearchResult } from './api';
import { findSavedPlaces, indexSavedPlaces } from './savedPlaces';

const place: SearchResult = {
  id: 'a', name: 'Mercado de San Ignacio', subtitle: 'Cayo District', lat: 17.16, lon: -89.07, kind: 'poi',
};
const cafe: SearchResult = { ...place, id: 'b', name: 'Café Belice' };
const index = indexSavedPlaces([place, cafe], [{ label: 'Home Casa', place }]);

it('matches spelling prefixes, address words, accents and shortcut aliases locally', () => {
  expect(findSavedPlaces('san ign cayo', index)).toEqual([place]);
  expect(findSavedPlaces('cafe', index)).toEqual([cafe]);
  expect(findSavedPlaces('CASA', index)).toEqual([place]);
  expect(findSavedPlaces('san pedro', index)).toEqual([]);
});
