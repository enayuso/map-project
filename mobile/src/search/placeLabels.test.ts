import { placeSubtitle } from './placeLabels';
import type { SearchResult } from './api';

const lamanai: SearchResult = {
  id: 'place-123', kind: 'place', name: 'Lamanai', lat: 18.08, lon: -88.56,
  subtitle: 'Lamanai, Lamanai Alley, Louisiana, Orange Walk Town',
};

test('search subtitles drop a repeated name and preserve the distinct street', () => {
  expect(placeSubtitle(lamanai, 'en')).toBe('Lamanai Alley, Louisiana, Orange Walk Town');
  expect(placeSubtitle(lamanai, 'es')).toBe('Lamanai Alley, Louisiana, Orange Walk Town');
  expect(placeSubtitle({ ...lamanai, subtitle: 'Lamanai Alley, Orange Walk Town' }, 'es'))
    .toBe('Lamanai Alley, Orange Walk Town');
});

test('structured category and locality labels still use the app language', () => {
  expect(placeSubtitle({ ...lamanai, category: 'hotel_lodging', locality: 'Orange Walk', subtitle: 'hotel lodging · Orange Walk' }, 'es'))
    .toBe('Alojamiento · Orange Walk');
});
