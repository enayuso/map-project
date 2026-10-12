import { freshness } from './freshness';

const iso = (ms: number) => new Date(ms).toISOString();

describe('freshness', () => {
  const now = Date.parse('2026-10-12T12:00:00Z');
  it('is fresh within three minutes', () => {
    expect(freshness(iso(now - 20_000), now)).toEqual({ stale: false, key: 'now', n: 0 });
    expect(freshness(iso(now - 2 * 60_000), now)).toEqual({ stale: false, key: 'min', n: 2 });
  });
  it('is stale after three minutes, in minutes then hours', () => {
    expect(freshness(iso(now - 5 * 60_000), now)).toEqual({ stale: true, key: 'min', n: 5 });
    expect(freshness(iso(now - 3 * 3600_000), now)).toEqual({ stale: true, key: 'hour', n: 3 });
  });
  it('treats unparseable or future timestamps as fresh', () => {
    expect(freshness('garbage', now).stale).toBe(false);
    expect(freshness(iso(now + 5000), now).stale).toBe(false);
  });
});
