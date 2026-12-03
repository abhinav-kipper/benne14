import { describe, expect, it } from 'vitest';
import { boardCode } from '@/app/board/awake';

describe('what the TV says about staying awake', () => {
  const ok = { chrome: 120, lock: true, video: true, away: 0, awayMs: 0, offline: 0 };
  it('is a short code: browser, wake lock, video, times away, network losses', () => {
    expect(boardCode(ok)).toBe('c120 LV a0/0m o0');
    expect(boardCode({ ...ok, chrome: 74, lock: false, away: 3, awayMs: 12.4 * 60_000, offline: 2 })).toBe(
      'c74 lV a3/12m o2',
    );
    expect(boardCode({ ...ok, chrome: null, video: false })).toBe('c? Lv a0/0m o0');
    // sound: on, or still off ten minutes after the page opened
    expect(boardCode({ ...ok, sound: 'S' })).toBe('c120 LVS a0/0m o0');
    expect(boardCode({ ...ok, sound: 's' })).toBe('c120 LVs a0/0m o0');
  });
  it('always fits the 24 characters the screens table allows', () => {
    const worst = boardCode({
      chrome: 1234,
      lock: true,
      video: true,
      away: 1e9,
      awayMs: 1e15,
      offline: 1e9,
      sound: 's',
    });
    expect(worst).toBe('c1234 LVs a999/999m o999');
    expect(worst.length).toBeLessThanOrEqual(24);
  });
});
