import { describe, expect, it } from 'vitest';
import { cookieLine, cookieValue, pickKept } from '@/lib/client/keep';

// The kitchen tablet's browser empties its storage every few hours and keeps its cookies
// (2026-12-09): what a screen must not forget is kept in both, and the cookie gives it back.
describe('what a shop screen keeps through a wiped storage', () => {
  it('finds one cookie among the others, whatever the spacing', () => {
    const all = 'b14seen=1764488777109; b14dev=11a4tlkhmxg62z1s;b14sound=1';
    expect(cookieValue(all, 'b14dev')).toBe('11a4tlkhmxg62z1s');
    expect(cookieValue(all, 'b14sound')).toBe('1');
    expect(cookieValue(all, 'b14seen')).toBe('1764488777109');
    expect(cookieValue(all, 'b14')).toBeNull(); // a name is the whole name
    expect(cookieValue('', 'b14dev')).toBeNull();
    expect(cookieValue('b14dev=%E0%A4%A', 'b14dev')).toBeNull(); // unreadable is the same as absent
  });
  it('believes the storage first, and the cookie when the storage has lost it', () => {
    expect(pickKept('fromstorage1', 'fromcookie01')).toEqual({ value: 'fromstorage1', wiped: false });
    expect(pickKept(null, 'fromcookie01')).toEqual({ value: 'fromcookie01', wiped: true });
    expect(pickKept('', 'fromcookie01')).toEqual({ value: 'fromcookie01', wiped: true });
    expect(pickKept(null, null)).toEqual({ value: null, wiped: false }); // a first visit, not a wipe
    expect(pickKept(null, '')).toEqual({ value: null, wiped: false });
  });
  it('keeps a cookie for as long as a browser allows, and removes it with the same attributes', () => {
    expect(cookieLine('b14dev', '11a4tlkhmxg62z1s', true)).toBe(
      'b14dev=11a4tlkhmxg62z1s; max-age=34560000; path=/; samesite=lax; secure',
    );
    expect(cookieLine('b14staff', '2468', false)).toBe('b14staff=2468; max-age=34560000; path=/; samesite=lax');
    // forgetting: no value, gone at once, and the same path and `secure` as the cookie it removes
    expect(cookieLine('b14staff', null, true)).toBe('b14staff=; max-age=0; path=/; samesite=lax; secure');
    expect(cookieLine('b14staff', null, false)).toBe('b14staff=; max-age=0; path=/; samesite=lax');
    // a value is never able to add an attribute of its own, and reads back as it was written
    const line = cookieLine('b14dev', 'a;b=c d', true);
    expect(line.split(';')[0]).toBe('b14dev=a%3Bb%3Dc%20d');
    expect(cookieValue(line.split(';')[0], 'b14dev')).toBe('a;b=c d');
  });
});
