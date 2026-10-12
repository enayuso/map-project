/**
 * GPX 1.1 export/import for routes and measured paths (Kakao Map ships GPX
 * save/load for walking routes; see docs/research/16-next-features-2026-10.md).
 * Dependency-free: GPX track points are simple enough that a few regexes
 * beat pulling in an XML parser for this one job.
 *
 * Export hands the text to the OS share sheet (Share.share — no file-system
 * module in this app). Import is paste-based for the same reason: it is
 * "paste GPX text," not a file picker, and the UI says so.
 */

export type LonLat = [number, number];

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function toGpx(name: string, coordinates: LonLat[]): string {
  const pts = coordinates
    .map(([lon, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"></trkpt>`)
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="BelizeMap" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <trk>',
    `    <name>${escapeXml(name)}</name>`,
    '    <trkseg>',
    pts,
    '    </trkseg>',
    '  </trk>',
    '</gpx>',
  ].join('\n');
}

export type ParsedGpx = { name: string | null; coordinates: LonLat[] };

const MAX_POINTS = 1500; // plenty for a polyline overlay; keeps the map responsive

/**
 * Pulls track points (<trkpt>), falling back to route points (<rtept>) and
 * then waypoints (<wpt>), in document order. Returns null when the text has
 * no usable coordinates. Very long tracks are thinned evenly (first and last
 * point always kept).
 */
export function parseGpx(text: string): ParsedGpx | null {
  if (!/<gpx[\s>]/i.test(text)) return null;
  const grab = (tag: string): LonLat[] => {
    const out: LonLat[] = [];
    const re = new RegExp(`<${tag}\\b([^>]*)>`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const lat = /\blat\s*=\s*["']([^"']+)["']/i.exec(m[1]);
      const lon = /\blon\s*=\s*["']([^"']+)["']/i.exec(m[1]);
      if (!lat || !lon) continue;
      const la = parseFloat(lat[1]);
      const lo = parseFloat(lon[1]);
      if (Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180) out.push([lo, la]);
    }
    return out;
  };
  let coords = grab('trkpt');
  if (coords.length === 0) coords = grab('rtept');
  if (coords.length === 0) coords = grab('wpt');
  if (coords.length === 0) return null;
  if (coords.length > MAX_POINTS) {
    const step = (coords.length - 1) / (MAX_POINTS - 1);
    coords = Array.from({ length: MAX_POINTS }, (_, i) => coords[Math.round(i * step)]);
  }
  const name = /<name>([\s\S]*?)<\/name>/i.exec(text);
  return { name: name ? unescapeXml(name[1].trim()) : null, coordinates: coords };
}
