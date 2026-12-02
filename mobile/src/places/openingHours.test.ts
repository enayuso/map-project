import { formatOpeningHours, openStatus } from './openingHours';

// Belize is UTC-6: 15:00Z on a given day is 09:00 local.
const at = (iso: string) => new Date(iso);
// 2026-10-12 is a Monday.
const MON_9AM = at('2026-10-12T15:00:00Z');
const MON_11PM = at('2026-10-13T05:00:00Z'); // 23:00 Monday local
const SUN_NOON = at('2026-10-18T18:00:00Z');
const TUE_1AM = at('2026-10-13T07:00:00Z'); // 01:00 Tuesday local

describe('openStatus', () => {
  it('handles the common single-rule form', () => {
    expect(openStatus('Mo-Su 09:00-22:00', MON_9AM)).toBe('open');
    expect(openStatus('Mo-Su 09:00-22:00', MON_11PM)).toBe('closed');
    expect(openStatus('Mo-Sa 07:30-17:00', MON_9AM)).toBe('open');
    expect(openStatus('Mo-Sa 07:30-17:00', SUN_NOON)).toBe('closed'); // Sunday not listed
  });

  it('uses Belize local time, not the phone/UTC clock', () => {
    // 04:00Z Monday is still Sunday 22:00 in Belize.
    expect(openStatus('Mo 00:00-23:59', at('2026-10-12T04:00:00Z'))).toBe('closed');
    expect(openStatus('Su 20:00-23:00', at('2026-10-12T04:00:00Z'))).toBe('open');
  });

  it('supports multiple rules, "off", multiple ranges and 24/7', () => {
    expect(openStatus('Mo-Sa 08:00-18:00; Su off', SUN_NOON)).toBe('closed');
    expect(openStatus('Mo-Su 08:00-12:00,14:00-18:00', at('2026-10-12T19:30:00Z'))).toBe('closed'); // 13:30 lunch gap
    expect(openStatus('Mo-Su 08:00-12:00,14:00-18:00', at('2026-10-12T21:00:00Z'))).toBe('open'); // 15:00
    expect(openStatus('24/7', MON_11PM)).toBe('open');
  });

  it('later rules override earlier ones for the same day', () => {
    expect(openStatus('Mo-Su 09:00-22:00; Mo off', MON_9AM)).toBe('closed');
    expect(openStatus('Mo-Su 09:00-22:00; Mo off', SUN_NOON)).toBe('open');
  });

  it('handles overnight ranges, including the morning after', () => {
    expect(openStatus('Mo-Su 18:00-02:00', MON_11PM)).toBe('open');
    expect(openStatus('Mo-Su 18:00-02:00', TUE_1AM)).toBe('open'); // yesterday's range still running
    expect(openStatus('Mo-Su 18:00-02:00', MON_9AM)).toBe('closed');
  });

  it('refuses to guess on syntax it does not understand', () => {
    for (const h of ['Mo-Fr 09:00-17:00; PH off', 'sunrise-sunset', 'Jun-Aug Mo-Su 10:00-18:00', 'by appointment', 'Mo-Fr 9am-5pm', '']) {
      expect(openStatus(h, MON_9AM)).toBeNull();
    }
    expect(openStatus(undefined, MON_9AM)).toBeNull();
  });
});

it('presents split council hours as two local day ranges', () => {
  const schedule = 'Mo-Th 08:00-12:00,13:00-16:00; Fr 08:00-12:00,13:00-15:00';
  const labels = formatOpeningHours(schedule, 'en-US', 'Closed', 'Open 24 hours')
    .map(label => label.replace(/\s+/g, ' '));
  expect(labels).toEqual(['Mon–Thu 8:00 AM–12:00 PM, 1:00 PM–4:00 PM', 'Fri 8:00 AM–12:00 PM, 1:00 PM–3:00 PM']);
});
