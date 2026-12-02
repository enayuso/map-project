import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SearchResult } from '../search/api';
import { isSavedLocation, listSavedDirections, makeSavedDirections, removeSavedDirections, toggleSavedDirections } from './savedDirections';

const place = (id: string, lat = 17.5): SearchResult => ({ id, name: id, kind: 'place', subtitle: '', lat, lon: -88.2 });

beforeEach(async () => { await AsyncStorage.clear(); });

it('stores separate modes and atomically applies concurrent saves and removals', async () => {
  const drive = makeSavedDirections(place('museum'), place('school'), 'auto', true);
  const walk = makeSavedDirections(place('museum'), place('school'), 'pedestrian', true);
  expect(walk.preferPaved).toBe(false);
  await Promise.all([toggleSavedDirections(drive), toggleSavedDirections(walk), removeSavedDirections(drive.id)]);
  expect(await listSavedDirections()).toEqual([walk]);
  await toggleSavedDirections(walk);
  expect(await listSavedDirections()).toEqual([]);
});

it('stores a current-location endpoint as a fixed, accurately labeled pin', () => {
  const a = makeSavedDirections(place('current-location'), place('museum'), 'auto', false);
  const b = makeSavedDirections(place('museum'), place('current-location', 17.51), 'auto', false);
  expect(isSavedLocation(a.origin)).toBe(true);
  expect(a.origin.lat).toBe(17.5);
  expect(b.destination.name).toBe('Saved location');
  expect(b.destination.lat).toBe(17.51);
  expect(makeSavedDirections(a.origin, a.destination, a.costing, a.preferPaved).id).toBe(a.id);
});

it('ignores invalid entries without throwing away valid saved directions', async () => {
  const good = makeSavedDirections(place('museum'), place('school'), 'auto', false);
  await AsyncStorage.setItem('belizemap:saved-directions:v1', JSON.stringify([null, { id: 'broken' }, good]));
  expect(await listSavedDirections()).toEqual([good]);
});
