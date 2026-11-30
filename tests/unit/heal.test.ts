import { describe, expect, it } from 'vitest';
import { net } from '@/lib/client/http';
import { challengedLately, healDue, pickWait } from '@/lib/client/screen';

const NOW = 1_800_000_000_000;
const min = 60_000;

describe('a screen shut out by the host’s browser check', () => {
  it('reloads only after several challenged answers in a row, lasting a few seconds', () => {
    expect(healDue({ streak: 0, since: 0 }, [], NOW)).toBe(false);
    expect(healDue({ streak: 2, since: NOW - 30_000 }, [], NOW)).toBe(false); // one stray page is not a block
    expect(healDue({ streak: 5, since: NOW - 3000 }, [], NOW)).toBe(false); // a burst within three seconds
    expect(healDue({ streak: 3, since: NOW - 9000 }, [], NOW)).toBe(true);
  });
  it('does not reload again within three minutes, nor more than three times in half an hour', () => {
    const shut = { streak: 9, since: NOW - 60_000 };
    expect(healDue(shut, [NOW - 2 * min], NOW)).toBe(false);
    expect(healDue(shut, [NOW - 4 * min], NOW)).toBe(true);
    expect(healDue(shut, [NOW - 25 * min, NOW - 15 * min, NOW - 5 * min], NOW)).toBe(false);
    expect(healDue(shut, [NOW - 45 * min, NOW - 15 * min, NOW - 5 * min], NOW)).toBe(true); // the oldest has aged out
  });
});

describe('reloading for a new version', () => {
  it('picks each screen its own moment inside its window', () => {
    expect(pickWait([0, 20_000], 0)).toBe(0);
    expect(pickWait([20_000, 50_000], 0.5)).toBe(35_000);
    expect(pickWait([60_000, 180_000], 1)).toBe(180_000);
  });
  it('knows when the host has been challenging this screen lately', () => {
    net.lastChallenge = 0;
    expect(challengedLately(NOW)).toBe(false);
    net.lastChallenge = NOW - 5 * min;
    expect(challengedLately(NOW)).toBe(true);
    net.lastChallenge = NOW - 20 * min;
    expect(challengedLately(NOW)).toBe(false);
    net.lastChallenge = 0;
  });
});
