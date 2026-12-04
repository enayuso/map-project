import AsyncStorage from '@react-native-async-storage/async-storage';
import { addFavorite, addRecentSearch, clearRecentSearches, getFavorites, getRecentSearches, removeFavorite, removeRecentSearch, updateFavoriteDetails } from './favorites';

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
    expect((await getFavorites())[0].place).toEqual({ ...oldResult, name: '17.5, -88.2' });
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
    expect((await getFavorites()).map(({ place: saved }) => saved.id)).toEqual(['a']);
  });
});

describe('private saved-place details', () => {
  beforeEach(async () => { await AsyncStorage.clear(); });

  it('loads legacy favorites and keeps edited details separate from the place and recent history', async () => {
    const saved = place('historic-spot');
    await AsyncStorage.setItem('belizemap:favorites', JSON.stringify([saved]));
    expect(await getFavorites()).toEqual([{ place: saved }]);

    const [{ place: publicPlace }] = await updateFavoriteDetails(saved.id, { nickname: ' Family stop ', note: ' Rear entrance ' });
    await addRecentSearch(publicPlace);
    expect(await getRecentSearches()).toEqual([saved]);
    expect(await getFavorites()).toEqual([{ place: saved, privateDetails: { nickname: 'Family stop', note: 'Rear entrance' } }]);

    await updateFavoriteDetails(saved.id, { nickname: ' ', note: '' });
    expect(await getFavorites()).toEqual([{ place: saved }]);
  });

  it('reports storage failures and never restores private details after removing a favorite', async () => {
    const saved = place('historic-spot');
    const privateDetails = { nickname: 'Family stop', note: 'Rear entrance' };
    await addFavorite(saved);
    const failure = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('Storage unavailable'));
    try {
      await expect(updateFavoriteDetails(saved.id, privateDetails)).rejects.toThrow('Storage unavailable');
      expect(await getFavorites()).toEqual([{ place: saved }]);
    } finally {
      failure.mockRestore();
    }
    await updateFavoriteDetails(saved.id, privateDetails);
    await removeFavorite(saved.id);
    await expect(updateFavoriteDetails(saved.id, privateDetails)).rejects.toThrow('Saved place no longer exists');
    expect(await addFavorite(saved)).toEqual([{ place: saved }]);
  });

  it('preserves existing notes if a favorite cannot read storage before adding or removing', async () => {
    const saved = place('historic-spot');
    const privateDetails = { nickname: 'Family stop', note: 'Rear entrance' };
    await addFavorite(saved);
    await updateFavoriteDetails(saved.id, privateDetails);
    const read = jest.spyOn(AsyncStorage, 'getItem');
    try {
      read.mockRejectedValueOnce(new Error('Storage unavailable'));
      await expect(addFavorite(place('other'))).rejects.toThrow('Storage unavailable');
      read.mockRejectedValueOnce(new Error('Storage unavailable'));
      await expect(removeFavorite('other')).rejects.toThrow('Storage unavailable');
      expect(await getFavorites()).toEqual([{ place: saved, privateDetails }]);
    } finally {
      read.mockRestore();
    }
  });
});
