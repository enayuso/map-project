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

it('matches private details without replacing the returned place name or data', () => {
  const privateIndex = indexSavedPlaces([place, cafe], [], id => id === place.id ? 'Tía Rosa · Use the back gate' : '');
  expect(findSavedPlaces('tia', privateIndex)).toEqual([place]);
  expect(findSavedPlaces('back gate', privateIndex)).toEqual([place]);
  expect(findSavedPlaces('cayo gate', privateIndex)).toEqual([place]);
});
