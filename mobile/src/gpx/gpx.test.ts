import { parseGpx, toGpx, type LonLat } from './gpx';

const track: LonLat[] = [
  [-88.1976, 17.4961],
  [-88.19, 17.5],
  [-88.18, 17.51],
];

describe('gpx', () => {
  it('round-trips a track (to the 6-decimal precision it writes)', () => {
    const parsed = parseGpx(toGpx('Belize City → Fort George', track))!;
    expect(parsed.coordinates).toEqual(track);
    expect(parsed.name).toBe('Belize City → Fort George');
  });

  it('escapes XML-significant characters in the name', () => {
    const xml = toGpx('Tom & "Jerry" <test>', track);
    expect(xml).toContain('Tom &amp; &quot;Jerry&quot; &lt;test&gt;');
    expect(xml).not.toContain('Tom & "Jerry"');
    expect(parseGpx(xml)!.name).toBe('Tom & "Jerry" <test>');
  });

  it('reads a GPX 1.0/1.1 file written by another app, in either attribute order', () => {
    const other = `<?xml version="1.0"?><gpx version="1.0"><trk><trkseg>
      <trkpt lon="-88.5" lat="17.2"><ele>5</ele></trkpt>
      <trkpt lat='17.3' lon='-88.4'/></trkseg></trk></gpx>`;
    expect(parseGpx(other)!.coordinates).toEqual([[-88.5, 17.2], [-88.4, 17.3]]);
  });

  it('falls back to route points and then waypoints', () => {
    expect(parseGpx('<gpx><rte><rtept lat="1" lon="2"/><rtept lat="3" lon="4"/></rte></gpx>')!.coordinates).toEqual([[2, 1], [4, 3]]);
    expect(parseGpx('<gpx><wpt lat="5" lon="6"/></gpx>')!.coordinates).toEqual([[6, 5]]);
  });

  it('rejects text that is not GPX, or has no valid coordinates', () => {
    expect(parseGpx('hello')).toBeNull();
    expect(parseGpx('<kml></kml>')).toBeNull();
    expect(parseGpx('<gpx><trk><trkseg><trkpt lat="999" lon="2"/><trkpt lat="x" lon="y"/></trkseg></trk></gpx>')).toBeNull();
  });

  it('thins very long tracks, keeping the first and last points', () => {
    const long: LonLat[] = Array.from({ length: 5000 }, (_, i) => [-88 + i * 0.0001, 17 + i * 0.0001]);
    const parsed = parseGpx(toGpx('long', long))!;
    expect(parsed.coordinates.length).toBe(1500);
    expect(parsed.coordinates[0]).toEqual([long[0][0], long[0][1]].map(v => Number(v.toFixed(6))));
    expect(parsed.coordinates[1499]).toEqual([long[4999][0], long[4999][1]].map(v => Number(v.toFixed(6))));
  });
});
