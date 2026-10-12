import { localized } from './localized';

describe('localized', () => {
  const item = { description: 'English', descriptionEs: 'Español', name: 'Only English' };
  it('returns the Spanish field in Spanish and the English one otherwise', () => {
    expect(localized(item, 'description', 'es')).toBe('Español');
    expect(localized(item, 'description', 'en')).toBe('English');
  });
  it('falls back to English when no (or an empty) Spanish field exists', () => {
    expect(localized(item, 'name', 'es')).toBe('Only English');
    expect(localized({ ...item, descriptionEs: '  ' }, 'description', 'es')).toBe('English');
  });
});
