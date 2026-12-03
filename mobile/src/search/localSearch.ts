export const NEARBY_RADIUS_KM = 8;

const localSearchTerms = new Set([
  'town hall', 'town council', 'city hall', 'city council',
  'post office', 'police station', 'fire station', 'library', 'public library',
  'bus terminal', 'bus station', 'municipal market', 'hospital', 'central park',
]);

export function isLocalSearchTerm(term: string): boolean {
  return localSearchTerms.has(term);
}

export function includesSearchPhrase(words: string, term: string): boolean {
  return ` ${words} `.includes(` ${term} `);
}
