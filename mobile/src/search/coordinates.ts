/**
 * Coordinates typed or pasted into the search box ("17.4951, -88.1963", "17.4951 -88.1963",
 * "N 17.4951 W 88.1963", `17°29'42"N 88°11'47"W`). Like Plus Codes these are exact locations,
 * answered locally. Only points inside Belize's bounding box count, so ordinary numeric queries
 * ("123 456", street numbers) are never hijacked.
 */
export type ParsedCoordinates = { lat: number; lon: number };

const BELIZE = { minLat: 15.8, maxLat: 18.6, minLon: -89.3, maxLon: -87.4 };

function inBelize(lat: number, lon: number): boolean {
  return lat >= BELIZE.minLat && lat <= BELIZE.maxLat && lon >= BELIZE.minLon && lon <= BELIZE.maxLon;
}

type Comp = { value: number; hemi: string };

/**
 * Reads one coordinate from the token list starting at `i`: [letter] number [°] [min ′] [sec ″] [letter].
 * Returns null if it doesn't start with a letter or number.
 */
function readComponent(tokens: string[], start: number, allowPostLetter: boolean): { comp: Comp; next: number } | null {
  let i = start;
  let hemi = '';
  if (/^[NSEW]$/i.test(tokens[i] ?? '')) hemi = tokens[i++].toUpperCase();
  if (!/^-?\d/.test(tokens[i] ?? '')) return null;
  const nums: string[] = [tokens[i++]];
  const marks: string[] = [];
  while (i < tokens.length && /^[°º'′"″]+$/.test(tokens[i])) marks.push(tokens[i++]);
  // minutes / seconds, each introduced by a number followed by its mark
  let min: string | undefined;
  let sec: string | undefined;
  while (i + 1 < tokens.length && /^\d/.test(tokens[i]) && /^[°º'′"″]+$/.test(tokens[i + 1])) {
    const mark = tokens[i + 1];
    if (/^['′]$/.test(mark) && min === undefined) min = tokens[i];
    else if (/^("|″|'')$/.test(mark) && sec === undefined) sec = tokens[i];
    else break;
    i += 2;
  }
  if (!hemi && allowPostLetter && /^[NSEW]$/i.test(tokens[i] ?? '')) hemi = tokens[i++].toUpperCase();
  const deg = Math.abs(parseFloat(nums[0]));
  let value = deg + (min ? parseFloat(min) / 60 : 0) + (sec ? parseFloat(sec) / 3600 : 0);
  if (nums[0].startsWith('-')) value = -value;
  if (hemi === 'S' || hemi === 'W') value = -Math.abs(value);
  return { comp: { value, hemi }, next: i };
}

export function parseCoordinateQuery(query: string): ParsedCoordinates | null {
  if (/[^0-9NSEWnsew\s,;.\-°º'′"″]/.test(query)) return null; // any other character: it's a text query
  const tokens = query.match(/[NSEW]|-?\d+(?:\.\d+)?|''|[°º'′"″]/gi);
  if (!tokens) return null;
  // Strip separators already (the tokenizer skips commas/semicolons/spaces).
  const first = readComponent(tokens, 0, true);
  if (!first) return null;
  const second = readComponent(tokens, first.next, true);
  if (!second || second.next !== tokens.length) return null;
  const firstIsLon = first.comp.hemi === 'E' || first.comp.hemi === 'W';
  const lat = firstIsLon ? second.comp.value : first.comp.value;
  const lon = firstIsLon ? first.comp.value : second.comp.value;
  if (!inBelize(lat, lon)) return null;
  return { lat, lon };
}
