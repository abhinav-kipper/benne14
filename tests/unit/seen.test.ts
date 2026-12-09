import { describe, expect, it } from 'vitest';
import { NO_SEEN, SEEN, dayStartIso, isSeen, seenCounts, seenFrom, weekStart } from '@/lib/seen';

describe('menus opened from the table card', () => {
  it('the plain address is the card; a link elsewhere says where; a made-up word is the card', () => {
    expect(seenFrom(undefined)).toBe('menu');
    expect(seenFrom(null)).toBe('menu');
    expect(seenFrom('google')).toBe('menu-google');
    expect(seenFrom('Instagram')).toBe('menu-instagram');
    expect(seenFrom('whatsapp')).toBe('menu-whatsapp');
    for (const junk of ['', 'x', 'menu', 'google ', '<script>', 7, {}, 'a'.repeat(500)])
      expect(seenFrom(junk), String(junk)).toBe('menu');
    expect(SEEN.every(isSeen)).toBe(true);
    expect(isSeen('menu-tiktok')).toBe(false);
    // every word that can be stored fits the database's rule (migration 0028)
    for (const s of SEEN) expect(s).toMatch(/^[a-z][a-z-]{1,23}$/);
  });
  it('a day and a week begin at midnight in India', () => {
    expect(dayStartIso('2026-12-09')).toBe('2026-12-08T18:30:00.000Z');
    expect(weekStart('2026-12-09')).toBe('2026-12-03');
    expect(weekStart('2027-01-02')).toBe('2026-12-27'); // across a month and a year
  });
  it('counts today and the last seven days from the card, and links elsewhere apart', () => {
    const rows = [
      { at: '2026-12-09T13:00:00.000Z', what: 'menu' }, // today, 6:30 pm
      { at: '2026-12-08T18:30:00.000Z', what: 'menu' }, // today, the first second
      { at: '2026-12-08T18:29:59.000Z', what: 'menu' }, // yesterday, the last second
      { at: '2026-12-03T10:00:00.000Z', what: 'menu' }, // six days ago: in the week
      { at: '2026-12-02T18:29:59.000Z', what: 'menu' }, // seven days ago: out
      { at: '2026-12-09T14:00:00.000Z', what: 'menu-google' },
      { at: '2026-12-09T15:00:00.000Z', what: 'something-else' }, // not ours to count
    ];
    expect(seenCounts(rows, '2026-12-09')).toEqual({
      today: 2,
      week: 4,
      elsewhere: 1,
      lastAt: '2026-12-09T14:00:00.000Z',
    });
    expect(seenCounts([], '2026-12-09')).toEqual(NO_SEEN);
  });
});
