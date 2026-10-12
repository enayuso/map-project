import AsyncStorage from '@react-native-async-storage/async-storage';
import { addRecentSearch, clearRecentSearches, getRecentSearches } from './favorites';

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

  it('can be cleared', async () => {
    await addRecentSearch(place('a'));
    await clearRecentSearches();
    expect(await getRecentSearches()).toEqual([]);
  });
});
