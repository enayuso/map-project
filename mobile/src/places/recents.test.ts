import AsyncStorage from '@react-native-async-storage/async-storage';
import { addFavorite, addRecentSearch, clearRecentSearches, getFavorites, getRecentSearches, removeRecentSearch } from './favorites';

const place = (id: string) => ({ id, name: id, subtitle: '', lat: 17.5, lon: -88.2, kind: 'place' as const });

describe('recent searches', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('keeps most recent first without duplicates', async () => {
    await addRecentSearch(place('a'));
    await addRecentSearch(place('b'));
    await addRecentSearch(place('a'));
    expect((await getRecentSearches()).map(p => p.id)).toEqual(['a', 'b']);
  });

  it('displays old coordinate results without the former map pin prefix', async () => {
    const oldResult = { ...place('coords:17.5,-88.2'), name: '📍 17.5, -88.2' };
    const namedPlace = { ...place('osm:42'), name: '📍 Cafe' };
    await Promise.all([addFavorite(oldResult), addRecentSearch(oldResult), addRecentSearch(namedPlace)]);
    expect((await getFavorites())[0]).toEqual({ ...oldResult, name: '17.5, -88.2' });
    expect((await getRecentSearches()).map(result => result.name)).toEqual(['📍 Cafe', '17.5, -88.2']);
  });

  it('can be cleared', async () => {
    await addRecentSearch(place('a'));
    await clearRecentSearches();
    expect(await getRecentSearches()).toEqual([]);
  });
  it('orders overlapping visits and removes one recent entry without removing its saved place', async () => {
    await addFavorite(place('a'));
    await Promise.all([addRecentSearch(place('a')), addRecentSearch(place('b')), removeRecentSearch('a')]);
    expect((await getRecentSearches()).map(p => p.id)).toEqual(['b']);
    expect((await getFavorites()).map(p => p.id)).toEqual(['a']);
  });
});
