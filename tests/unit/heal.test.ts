import { describe, expect, it } from 'vitest';
import { mitigated, net } from '@/lib/client/http';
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

describe('an answer the host put in the shop’s place', () => {
  const answer = (status: number, headers: Record<string, string>) => ({ status, headers: new Headers(headers) });
  it('is a challenge when the host says so, or sends its page with a 403', () => {
    expect(mitigated(answer(403, { 'x-vercel-mitigated': 'challenge', 'content-type': 'text/html' }))).toBe(
      'challenge',
    );
    expect(mitigated(answer(403, { 'content-type': 'text/html; charset=utf-8' }))).toBe('challenge');
  });
  it('is a refusal no reload gets past when it is a deny or "too many requests"', () => {
    expect(mitigated(answer(403, { 'x-vercel-mitigated': 'deny', 'content-type': 'text/html' }))).toBe('refused');
    expect(mitigated(answer(429, { 'content-type': 'text/html' }))).toBe('refused');
  });
  it('is nothing of the kind when the shop’s own server answered, whatever it said', () => {
    expect(mitigated(answer(200, { 'content-type': 'application/json' }))).toBe(null);
    expect(mitigated(answer(403, { 'content-type': 'application/json' }))).toBe(null); // a wrong PIN
    expect(mitigated(answer(429, { 'content-type': 'application/json' }))).toBe(null); // our own rate limit
    expect(mitigated(answer(200, { 'content-type': 'text/html' }))).toBe(null); // a router's page
  });
});
