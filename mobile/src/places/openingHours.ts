/**
 * Tiny evaluator for the simple end of OSM's `opening_hours` syntax — enough
 * for the patterns that actually occur in Belize's data ("Mo-Su 09:00-22:00",
 * "Mo-Sa 07:30-17:00; Su off", "24/7", multiple ranges, overnight ranges).
 * Anything fancier (months, holidays, "sunrise", week numbers) makes
 * openStatus() return null — we then show the raw text and make NO open/closed
 * claim, rather than risk telling someone a place is open when it isn't.
 *
 * Evaluated in Belize local time (UTC-6, no DST) like seasonalStatus.ts, since
 * the places are in Belize regardless of the phone's timezone.
 */

export type OpenStatus = 'open' | 'closed';

const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const BELIZE_UTC_OFFSET_MS = -6 * 60 * 60 * 1000;

type Rule = { days: Set<number>; ranges: [number, number][] | 'off' };

function parseDays(spec: string): Set<number> | null {
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const m = /^(Su|Mo|Tu|We|Th|Fr|Sa)(?:-(Su|Mo|Tu|We|Th|Fr|Sa))?$/.exec(part.trim());
    if (!m) return null;
    const a = DAYS.indexOf(m[1]);
    const b = m[2] ? DAYS.indexOf(m[2]) : a;
    for (let d = a; ; d = (d + 1) % 7) {
      out.add(d);
      if (d === b) break;
    }
  }
  return out;
}

function parseRanges(spec: string): [number, number][] | null {
  const out: [number, number][] = [];
  for (const part of spec.split(',')) {
    const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(part.trim());
    if (!m) return null;
    const start = +m[1] * 60 + +m[2];
    const end = +m[3] * 60 + +m[4];
    if (+m[1] > 24 || +m[3] > 24 || +m[2] > 59 || +m[4] > 59) return null;
    out.push([start, end]);
  }
  return out;
}

function parseRules(hours: string): Rule[] | null {
  const text = hours.trim();
  if (text === '24/7') return [{ days: new Set([0, 1, 2, 3, 4, 5, 6]), ranges: [[0, 1440]] }];
  const rules: Rule[] = [];
  for (const raw of text.split(';')) {
    const piece = raw.trim();
    if (!piece) continue;
    const m = /^([A-Za-z,\-]+)\s+(.+)$/.exec(piece);
    let days: Set<number> | null;
    let rest: string;
    if (m && /^[A-Za-z]/.test(m[1])) {
      days = parseDays(m[1]);
      rest = m[2];
    } else {
      days = new Set([0, 1, 2, 3, 4, 5, 6]); // time-only rule applies every day
      rest = piece;
    }
    if (!days) return null;
    if (/^(off|closed)$/i.test(rest.trim())) {
      rules.push({ days, ranges: 'off' });
      continue;
    }
    const ranges = parseRanges(rest);
    if (!ranges) return null;
    rules.push({ days, ranges });
  }
  return rules.length ? rules : null;
}

/** Render the same supported rules used for status, keeping unfamiliar syntax visible. */
export function formatOpeningHours(hours: string, lang: string, closed: string, alwaysOpen: string): string[] {
  if (hours.trim() === '24/7') return [alwaysOpen];
  const rules = parseRules(hours);
  if (!rules) return [hours];

  // These dates stand in for weekday and wall-clock labels. UTC prevents the
  // phone's time zone from shifting the published local schedule.
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' });
  const time = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  const dayLabel = (day: number) => weekday.format(new Date(Date.UTC(2026, 0, 4 + day)));
  const timeLabel = (minutes: number) => time.format(new Date(Date.UTC(2026, 0, 4, 0, minutes)));

  return rules.map(({ days, ranges }) => {
    const orderedDays = [...days];
    const consecutive = orderedDays.every((day, i) => i === 0 || day === (orderedDays[i - 1] + 1) % 7);
    const dayText = consecutive && orderedDays.length > 1
      ? `${dayLabel(orderedDays[0])}–${dayLabel(orderedDays[orderedDays.length - 1])}`
      : orderedDays.map(dayLabel).join(', ');
    const timeText = ranges === 'off'
      ? closed
      : ranges.map(([start, end]) => `${timeLabel(start)}–${timeLabel(end)}`).join(', ');
    return `${dayText}  ${timeText}`;
  });
}

/** null = can't tell (unparseable syntax) — callers must show no claim. */
export function openStatus(hours: string | undefined | null, at: Date = new Date()): OpenStatus | null {
  if (!hours) return null;
  const rules = parseRules(hours);
  if (!rules) return null;
  const local = new Date(at.getTime() + BELIZE_UTC_OFFSET_MS);
  const day = local.getUTCDay();
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const prevDay = (day + 6) % 7;

  // Later rules override earlier ones for the days they name (OSM semantics),
  // so evaluate the day's state by walking rules in order.
  const stateFor = (d: number): [number, number][] => {
    let state: [number, number][] = [];
    for (const r of rules) {
      if (!r.days.has(d)) continue;
      state = r.ranges === 'off' ? [] : r.ranges;
    }
    return state;
  };

  const today = stateFor(day);
  for (const [s, e] of today) {
    if (e > s ? minutes >= s && minutes < e : minutes >= s) return 'open'; // e <= s: runs past midnight
  }
  // Yesterday's overnight range spilling into this morning.
  for (const [s, e] of stateFor(prevDay)) {
    if (e <= s && e !== 1440 && minutes < e) return 'open';
  }
  return 'closed';
}
