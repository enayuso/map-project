#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { DEFAULT_CONFIG } from '../mobile/src/remoteConfig/types.ts';
import { formatBelizeArrivalTime } from '../mobile/src/routing/arrivalTime.ts';
import {
  INITIAL_PROGRESS, bearingBetween, buildRouteGeometry, stepProgress, tripMetrics,
} from '../mobile/src/routing/routeProgress.ts';

const { values } = parseArgs({
  options: {
    'gpx-dir': { type: 'string' },
    router: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});
if (values.help) {
  console.log('Usage: node --experimental-strip-types scripts/remote_pilot.mjs [--gpx-dir DIR] [--router VALHALLA_URL]');
  process.exit(0);
}

const [expected, detour] = await Promise.all([
  '../mobile/src/routing/__fixtures__/belizeCityCross.json',
  './fixtures/belize-city-detour.json',
].map(async file => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'))));
const navigation = DEFAULT_CONFIG.navigation;
const drive = {
  toleranceM: navigation.offRouteDriveM,
  misses: navigation.offRouteMisses,
  minOffMs: navigation.offRouteMinSeconds * 1000,
  arrivalM: navigation.arrivalDriveM,
};
const geometry = buildRouteGeometry(expected.coordinates);
const speedMps = 8; // Playback speed, not a speed-limit or an ETA estimate.

function sampleTrack(coordinates) {
  const track = buildRouteGeometry(coordinates);
  let segment = 0;
  const points = [];
  const seconds = Math.ceil(track.totalM / speedMps);
  for (let elapsed = 0; elapsed <= seconds; elapsed++) {
    const distance = Math.min(elapsed * speedMps, track.totalM);
    while (segment < coordinates.length - 2 && track.cumM[segment + 1] < distance) segment++;
    const [fromLon, fromLat] = coordinates[segment];
    const [toLon, toLat] = coordinates[segment + 1];
    const length = track.cumM[segment + 1] - track.cumM[segment];
    const fraction = length ? (distance - track.cumM[segment]) / length : 0;
    points.push({
      lon: fromLon + fraction * (toLon - fromLon),
      lat: fromLat + fraction * (toLat - fromLat),
      accuracyM: 5, speedMps, timeMs: elapsed * 1000,
    });
  }
  return points;
}

function replay(fixes) {
  let state = INITIAL_PROGRESS;
  let reroute = null;
  let arrival = null;
  let skippedMs = 0;
  let previous = null;
  for (const fix of fixes) {
    const result = stepProgress(state, geometry, fix, drive);
    assert(result.state.alongM >= state.alongM, 'Route progress moved backwards');
    if (previous) skippedMs = Math.max(skippedMs, fix.timeMs - previous.timeMs);
    state = result.state;
    if (!reroute && result.needsReroute) {
      reroute = {
        fix,
        heading: previous ? bearingBetween(previous, fix) : null,
        offSinceMs: state.offSinceMs,
      };
    }
    previous = fix;
    const metrics = tripMetrics(geometry, expected.maneuvers, state.alongM, navigation.maneuverAdvanceM);
    if (state.everOnRoute && metrics.remainingDistanceM <= drive.arrivalM) {
      arrival ??= fix.timeMs;
    }
  }
  return { reroute, arrival, skippedMs };
}

function gpx(fixes, name, asTrack) {
  // The fixed date makes exports reproducible. Playback uses relative times.
  const start = Date.UTC(2026, 0, 1);
  const element = asTrack ? 'trkpt' : 'wpt';
  const points = fixes.map(fix => {
    const time = new Date(start + fix.timeMs).toISOString();
    return `    <${element} lat="${fix.lat.toFixed(7)}" lon="${fix.lon.toFixed(7)}"><time>${time}</time></${element}>`;
  }).join('\n');
  const content = asTrack ? `  <trk><name>${name}</name><trkseg>\n${points}\n  </trkseg></trk>` : points;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="BelizeMap pilot" xmlns="http://www.topografix.com/GPX/1/1">\n${content}\n</gpx>\n`;
}

async function verifyReplacementRoute({ fix, heading }) {
  const base = values.router.replace(/\/$/, '');
  const [lon, lat] = expected.coordinates.at(-1);
  const response = await fetch(`${base}/route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      locations: [
        {
          lat: fix.lat, lon: fix.lon,
          ...(heading == null ? {} : { heading: Math.round(heading), heading_tolerance: 60 }),
        },
        { lat, lon },
      ],
      costing: 'auto',
    }),
  });
  assert(response.ok, `Replacement route returned HTTP ${response.status}`);
  const { trip } = await response.json();
  assert(trip.summary.length > 0 && trip.legs[0].maneuvers.length > 1, 'Replacement route has no usable guidance');
  console.log(`Live Valhalla returned a ${trip.summary.length.toFixed(2)} km replacement route to the original destination.`);
}

const normalFixes = sampleTrack(expected.coordinates);
const normal = replay(normalFixes);
assert(normal.arrival !== null && !normal.reroute, 'The expected trace should reach arrival without rerouting');
console.log(`Normal drive reached arrival at ${normal.arrival / 1000} s without rerouting.`);
const simulatedDeparture = Date.parse('2026-12-01T20:00:00Z');
const arrival = new Date(simulatedDeparture + normal.arrival);
assert.equal(formatBelizeArrivalTime(arrival, 'en'), '2:05 PM');
assert.equal(formatBelizeArrivalTime(arrival, 'es'), '14:05');
console.log('The replay arrival instant formats as 2:05 PM in English and 14:05 in Spanish, Belize time.');

const gap = replay(normalFixes.filter(fix => fix.timeMs < 60000 || fix.timeMs >= 120000));
assert(gap.skippedMs === 61000 && gap.arrival !== null && !gap.reroute, 'Route did not recover from a 61 s gap between fixes');
console.log('A 61 s gap between fixes recovered and reached arrival without a reroute.');

const detourFixes = sampleTrack(detour.coordinates);
const missedTurn = replay(detourFixes);
assert(missedTurn.reroute && missedTurn.arrival === null, 'The Lakeview Street detour should request rerouting before arrival');
const { fix, offSinceMs } = missedTurn.reroute;
console.log(`Lakeview Street detour triggered rerouting at ${fix.timeMs / 1000} s (${(fix.timeMs - offSinceMs) / 1000} s off-route).`);
if (values.router) await verifyReplacementRoute(missedTurn.reroute);

const formatCoordinate = ([lon, lat]) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
console.log(`Directions origin ${formatCoordinate(expected.coordinates[0])}; destination ${formatCoordinate(expected.coordinates.at(-1))}.`);
if (values['gpx-dir']) {
  const directory = resolve(values['gpx-dir']);
  await mkdir(directory, { recursive: true });
  for (const [name, fixes] of [['belize-city-drive', normalFixes], ['belize-city-detour', detourFixes]]) {
    await Promise.all([
      writeFile(resolve(directory, `${name}-ios.gpx`), gpx(fixes, name, false)),
      writeFile(resolve(directory, `${name}-android.gpx`), gpx(fixes, name, true)),
    ]);
  }
  console.log(`Exported iOS waypoints and Android tracks to ${directory}.`);
}
