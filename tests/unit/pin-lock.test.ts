import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '@/lib/store/memory';

// Each test gets its own copy of the server's code (as the host runs several, and restarts them)
// over the one store they all share.
type Server = typeof import('@/lib/server');
const copy = async (): Promise<Server> => {
  vi.resetModules();
  return import('@/lib/server');
};
const settle = () => new Promise((r) => setTimeout(r, 30)); // the count is written after the answer has gone
let n = 0;
const address = () => `198.51.100.${++n}`;
const ask = (ip: string, pin: string, more: Record<string, string> = {}) =>
  new Request('http://x/api', { headers: { 'x-staff-pin': pin, 'x-forwarded-for': ip, ...more } });

beforeEach(() => {
  (globalThis as { __benneMemoryStore?: MemoryStore }).__benneMemoryStore = new MemoryStore();
  vi.stubEnv('STAFF_PIN', '4321');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_SECRET_KEY', '');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('wrong PINs, counted in the database', () => {
  it('a server copy that never saw the guessing still locks the address, from its first wrong PIN', async () => {
    const ip = address();
    const a = await copy();
    for (let i = 0; i < 30; i++) expect(a.staffCheck(ask(ip, '0000'))).toBe('bad');
    await settle();
    expect(a.staffCheck(ask(ip, '4321'))).toBe('locked');

    const b = await copy(); // a fresh copy: its own memory is empty
    expect(b.staffCheck(ask(ip, '0000'))).toBe('bad');
    await settle(); // the database says: thirty-one from this address
    expect(b.staffCheck(ask(ip, '4321'))).toBe('locked');
    expect(b.staffCheck(ask(address(), '4321'))).toBe('ok'); // nobody else is locked
  });

  it('a device the PIN was typed on keeps working while its address is locked, for the staff PIN only', async () => {
    vi.stubEnv('OWNER_PIN', '654321');
    const ip = address();
    const s = await copy();
    const key = s.newStaffKey();
    for (let i = 0; i < 30; i++) s.staffCheck(ask(ip, '0000'));
    await settle();
    expect(s.staffCheck(ask(ip, '4321'))).toBe('locked');
    expect(s.staffCheck(ask(ip, '4321', { 'x-staff-key': key }))).toBe('ok');
    expect(s.staffCheck(ask(ip, '0000', { 'x-staff-key': key }))).toBe('locked'); // the key opens nothing by itself
    expect(s.staffCheck(ask(ip, '', { 'x-staff-key': key }))).toBe('locked');
    // a made-up key, and the kiosk's key (a different kind), are no pass
    expect(s.staffCheck(ask(ip, '4321', { 'x-staff-key': 'k1.abcdefgh.' + 'A'.repeat(32) }))).toBe('locked');
    expect(s.staffCheck(ask(ip, '4321', { 'x-staff-key': s.newKioskKey() }))).toBe('locked');
    // a key from before the staff PIN was changed is worthless
    vi.stubEnv('STAFF_PIN', '9876');
    expect(s.staffCheck(ask(ip, '9876', { 'x-staff-key': key }))).toBe('locked');
  });

  it('the pass can never be used to try PINs: the owner’s PIN reads "locked" whether right or wrong', async () => {
    vi.stubEnv('OWNER_PIN', '654321');
    const ip = address();
    const s = await copy();
    const key = s.newStaffKey(); // someone who knows the staff PIN, hunting for the owner's
    for (let i = 0; i < 30; i++) s.staffCheck(ask(ip, '0000'));
    await settle();
    const withKey = (pin: string) => ask(ip, pin, { 'x-staff-key': key });
    // where the owner's PIN is asked for, the key is no pass at all
    expect(s.ownerCheck(withKey('654321'))).toBe('locked');
    expect(s.ownerCheck(withKey('111111'))).toBe('locked');
    expect(s.ownerCheck(withKey('4321'))).toBe('locked');
    // and where the staff PIN is asked for (the owner's works there too, unlocked), the right owner
    // PIN and a wrong one get the same answer
    expect(s.staffCheck(withKey('654321'))).toBe('locked');
    expect(s.staffCheck(withKey('111111'))).toBe('locked');
    // from an address that is not locked the owner's PIN works as ever
    expect(s.ownerCheck(ask(address(), '654321'))).toBe('ok');
  });

  it('tells the owner once when wrong PINs come from many addresses, and a few fumbles tell nobody', async () => {
    const s = await copy();
    const store = MemoryStore.shared();
    for (let i = 0; i < 5; i++) s.staffCheck(ask(address(), '0000'));
    await settle();
    expect((await store.listErrors(50)).filter((e) => e.message === s.PIN_GUESSING)).toHaveLength(0);
    for (let i = 0; i < 30; i++) s.staffCheck(ask(address(), '0000')); // one try each: no address is locked
    await settle();
    for (let i = 0; i < 30; i++) s.staffCheck(ask(address(), '0000')); // and it goes on: still one word
    await settle();
    const told = (await store.listErrors(50)).filter((e) => e.message === s.PIN_GUESSING);
    expect(told).toHaveLength(1);
    expect(told[0].detail).toMatch(/wrong PINs in ten minutes/);
    expect(told[0].message.startsWith('NOTE: ')).toBe(true); // a note: it never turns the System page red
    expect(JSON.stringify(told)).not.toContain('198.51.100'); // no address is written down
    expect(JSON.stringify(told)).not.toContain('0000'); // nor what was tried
  });

  it('a request with no PIN at all is nobody’s guess', async () => {
    const s = await copy();
    expect(s.pinSent(ask('203.0.113.9', ''))).toBe(false);
    expect(s.pinSent(new Request('http://x/api'))).toBe(false);
    expect(s.pinSent(ask('203.0.113.9', ' 4321 '))).toBe(true);
  });

  it('the kiosk’s test pad is counted apart: fumbling there never locks the kitchen', async () => {
    const ip = address();
    const s = await copy();
    for (let i = 0; i < 30; i++) s.testPinCheck(ask(ip, '0000'));
    await settle();
    expect(s.testPinCheck(ask(ip, '4321'))).toBe('locked');
    expect(s.staffCheck(ask(ip, '4321'))).toBe('ok');
  });
});
