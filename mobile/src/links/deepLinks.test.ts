import { parseDeepLink, placeLink } from './deepLinks';

describe('parseDeepLink', () => {
  it('parses the supported screens', () => {
    expect(parseDeepLink('belizemap://search')).toEqual({ type: 'search' });
    expect(parseDeepLink('belizemap://directions')).toEqual({ type: 'directions' });
    expect(parseDeepLink('belizemap://home')).toEqual({ type: 'home' });
    expect(parseDeepLink('belizemap://WORK')).toEqual({ type: 'work' });
    expect(parseDeepLink('  belizemap://search?x=1  ')).toEqual({ type: 'search' });
  });

  it('parses a place link by id and round-trips ids with unusual characters', () => {
    expect(parseDeepLink('belizemap://place/poi-123')).toEqual({ type: 'place', id: 'poi-123' });
    expect(parseDeepLink(placeLink('place-9:abc.x_y'))).toEqual({ type: 'place', id: 'place-9:abc.x_y' });
  });

  it('rejects anything that is not exactly a supported screen', () => {
    for (const bad of [
      null,
      undefined,
      '',
      'https://evil.example/search',
      'belizemap://',
      'belizemap://navigate/17.5,-88.2', // no such action — links can never start navigation
      'belizemap://share/ABC123',
      'belizemap://search/extra',
      'belizemap://place',
      'belizemap://place/',
      'belizemap://place/' + 'x'.repeat(81),
      'belizemap://place/a b',
      'belizemap://place/%E0%A4%A', // malformed escape
      'belizemap://place/<script>',
      'belizemap://place/../../etc',
    ]) {
      expect(parseDeepLink(bad as any)).toBeNull();
    }
  });
});
