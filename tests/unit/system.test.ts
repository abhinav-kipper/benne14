import { describe, expect, it } from 'vitest';
import {
  ago,
  clip,
  isDeviceId,
  isOnline,
  problems,
  UPI_DOWN,
  UPI_UP,
  upiState,
  worthAPush,
  type Device,
  type ErrorEntry,
  type SystemInput,
} from '@/lib/system';

const NOW = Date.parse('2026-11-14T10:00:00Z');
const at = (minsAgo: number) => new Date(NOW - minsAgo * 60_000).toISOString();
const dev = (kind: Device['kind'], seenMinsAgo: number, over: Partial<Device> = {}): Device => ({
  id: `${kind}00000001`,
  kind,
  screen: null,
  build: 'v2',
  shop: false,
  firstSeen: at(600),
  seenAt: at(seenMinsAgo),
  ...over,
});
const err = (minsAgo: number, source: ErrorEntry['source'] = 'kiosk'): ErrorEntry => ({
  at: at(minsAgo),
  source,
  message: 'boom',
  detail: null,
  build: 'v2',
  device: null,
});
const input = (over: Partial<SystemInput> = {}): SystemInput => ({
  now: NOW,
  open: true,
  build: 'v2',
  devices: [dev('kiosk', 0), dev('kitchen', 0), dev('board', 0)],
  errors: [],
  missingMigrations: [],
  testMode: false,
  payments: [],
  ...over,
});

describe('system page: what needs the owner’s eye', () => {
  it('reminds the owner a month before the FSSAI fee is due, and says so loudly once it is overdue', () => {
    const day = (d: number) => new Date(NOW + d * 24 * 3600_000 + 5.5 * 3600_000).toISOString().slice(0, 10);
    expect(problems(input({ fssaiFeePaidUpto: day(90) }))).toEqual([]);
    const soon = problems(input({ fssaiFeePaidUpto: day(20) }));
    expect(soon).toHaveLength(1);
    expect(soon[0]).toMatchObject({ key: 'fssai', level: 'warn' });
    expect(soon[0].text).toMatch(/due in (20|21) days/);
    expect(problems(input({ fssaiFeePaidUpto: day(-3) }))[0]).toMatchObject({
      key: 'fssai',
      level: 'bad',
      text: 'The FSSAI registration fee is overdue',
    });
  });

  it('says nothing when every screen is answering', () => {
    expect(problems(input())).toEqual([]);
  });

  it('a screen silent for two minutes during opening hours is a problem; the TV less urgent than kiosk and kitchen', () => {
    expect(isOnline(dev('kiosk', 1), NOW)).toBe(true);
    expect(isOnline(dev('kiosk', 3), NOW)).toBe(false);
    const p = problems(input({ devices: [dev('kiosk', 5), dev('kitchen', 0), dev('board', 9)] }));
    expect(p.map((x) => [x.level, x.text])).toEqual([
      ['bad', 'Kiosk has been silent since 5 min ago'],
      ['warn', 'TV board has been silent since 9 min ago'],
    ]);
    expect(p[0].hint).toContain('Wi-Fi');
  });

  it('once the shop’s own kiosk is picked, a phone showing the kiosk no longer hides a dead tablet', () => {
    const phone = dev('kiosk', 0, { id: 'phone0000001' });
    const tablet = dev('kiosk', 5, { id: 'tablet000001' });
    // nothing picked: any live kiosk counts
    expect(problems(input({ devices: [phone, tablet] })).filter((p) => p.text.includes('Kiosk'))).toEqual([]);
    const picked = problems(input({ devices: [phone, { ...tablet, shop: true }] }));
    expect(picked.map((p) => [p.level, p.text])).toContainEqual(['bad', 'Kiosk has been silent since 5 min ago']);
    // and a dead phone is nobody's problem while the shop's tablet is alive
    const fine = problems(
      input({
        devices: [
          { ...phone, seenAt: tablet.seenAt },
          { ...tablet, shop: true, seenAt: phone.seenAt },
        ],
      }),
    );
    expect(fine.filter((p) => p.text.includes('Kiosk'))).toEqual([]);
  });

  it('a picked screen gone silent while another shows the same screen: still an alarm, and it says to pick again', () => {
    // the kitchen tablet's browser lost its storage and came back as a new device (2026-12-09)
    const old = dev('kitchen', 2300, { id: 'oldtablet001', shop: true });
    const again = dev('kitchen', 0, { id: 'newtablet001' });
    const p = problems(input({ devices: [old, again] })).filter((x) => x.key === 'silent:kitchen');
    expect(p).toHaveLength(1);
    expect(p[0].level).toBe('bad'); // it may be a phone: the alarm stands until the owner says
    expect(p[0].hint).toContain('Another kitchen screen is on right now');
    expect(p[0].hint).toContain('Other devices');
    // nothing else of that kind is on: the plain hint
    const alone = problems(input({ devices: [old, dev('kitchen', 9, { id: 'newtablet001' })] }));
    expect(alone.find((x) => x.key === 'silent:kitchen')!.hint).not.toContain('Another');
    // a live kiosk is not "another kitchen screen"
    const other = problems(input({ devices: [old, dev('kiosk', 0)] }));
    expect(other.find((x) => x.key === 'silent:kitchen')!.hint).not.toContain('Another');
  });

  it('the customers’ menu page not opening is worth a look, never a notification', () => {
    expect(problems(input({ menuDown: null }))).toEqual([]);
    const p = problems(input({ menuDown: 'no dish is showing' }));
    expect(p.map((x) => [x.key, x.level])).toEqual([['menu-page', 'warn']]);
    expect(p[0].hint).toContain('no dish is showing');
    expect(p[0].hint).toContain('kiosk'); // customers can still order
    expect(worthAPush(p[0])).toBe(false);
  });

  it('a silent screen after closing time is not a problem, and a screen never connected is not a fault', () => {
    expect(problems(input({ open: false, devices: [dev('kiosk', 300)] }))).toEqual([]);
    expect(problems(input({ devices: [dev('kitchen', 0)] }))).toEqual([]);
  });

  it('two kiosks: one still answering means the kiosk is not down', () => {
    const two = [dev('kiosk', 30), dev('kiosk', 0, { id: 'kiosk00000002' }), dev('kitchen', 0), dev('board', 0)];
    expect(problems(input({ devices: two }))).toEqual([]);
  });

  it('flags a screen stuck on an old version, but not one that has only just connected', () => {
    const old = problems(input({ devices: [dev('kiosk', 0, { build: 'v1' }), dev('kitchen', 0), dev('board', 0)] }));
    expect(old).toEqual([expect.objectContaining({ level: 'warn', text: 'Kiosk is on an old version' })]);
    const fresh = [dev('kiosk', 0, { build: 'v1', firstSeen: at(2) }), dev('kitchen', 0), dev('board', 0)];
    expect(problems(input({ devices: fresh }))).toEqual([]);
  });

  it('compares a shop screen with the screens’ own version, not the build: an owner-app release leaves it current', () => {
    const on = (build: string) => [
      dev('kiosk', 0, { build }),
      dev('kitchen', 0, { build }),
      dev('board', 0, { build }),
    ];
    // the server is on a new build, the screens' version is unchanged and that is what they say
    expect(problems(input({ build: 'v3', screensBuild: 's1', devices: on('s1') }))).toEqual([]);
    // the screens' version moved on and a screen has not followed
    const behind = problems(input({ build: 'v3', screensBuild: 's2', devices: on('s1') }));
    expect(behind.map((p) => p.key)).toEqual(['old:kiosk', 'old:kitchen', 'old:board']);
  });
  it('says UPI is not working at the first failed start, for ten minutes, and counts it once', () => {
    const down = (minsAgo: number): ErrorEntry => ({
      ...err(minsAgo, 'server'),
      message: `${UPI_DOWN}Easebuzz answered 503`,
    });
    const p = problems(input({ errors: [down(1)] }));
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ key: 'upi-down', level: 'bad', text: 'UPI is not working on the kiosk' });
    expect(p[0].hint).toContain('turn Cash on');
    expect(worthAPush(p[0])).toBe(true);
    expect(problems(input({ errors: [down(11)] }))).toEqual([]);
    // a QR made since then means it works: no alert, whatever happened a minute ago
    expect(problems(input({ errors: [down(2)], upiBackAt: at(1) }))).toEqual([]);
    expect(problems(input({ errors: [down(1)], upiBackAt: at(5) })).map((x) => x.key)).toEqual(['upi-down']);
    expect(upiState([{ at: at(1), message: UPI_UP, source: 'server' }, down(2)])).toEqual({
      downAt: null,
      backAt: at(1),
    });
    expect(upiState([down(1), { at: at(5), message: UPI_UP, source: 'server' }])).toEqual({
      downAt: at(1),
      backAt: null,
    });
    expect(upiState([{ at: at(5), message: UPI_UP, source: 'server' }])).toEqual({ downAt: null, backAt: null });
    // anyone can write to the screens' log; only the server's own word counts
    const forged: ErrorEntry = { ...down(1), source: 'kiosk' };
    expect(problems(input({ errors: [forged] })).map((x) => x.key)).not.toContain('upi-down');
    expect(upiState([forged])).toEqual({ downAt: null, backAt: null });
    // three of them are still one message, not also "3 errors"
    expect(problems(input({ errors: [down(1), down(3), down(5)] })).map((x) => x.key)).toEqual(['upi-down']);
  });
  it('three errors in fifteen minutes is worth a look; server errors make it urgent; old ones do not count', () => {
    expect(problems(input({ errors: [err(1), err(20), err(40)] }))).toEqual([]);
    expect(problems(input({ errors: [err(1), err(5), err(9)] }))[0]).toMatchObject({ level: 'warn' });
    expect(problems(input({ errors: [err(1, 'server'), err(5), err(9)] }))[0]).toMatchObject({
      level: 'bad',
      text: '3 errors in the last 15 minutes',
    });
  });

  it('a payment flagged in the last day comes first; test mode and a missing database update are listed', () => {
    const p = problems(
      input({
        testMode: true,
        missingMigrations: ['0012_system_watch'],
        payments: [
          { at: at(30), subject: 'Order 42', note: 'Paid ₹219 after the order was cancelled' },
          { at: at(60 * 30), subject: 'Order 7' },
        ],
      }),
    );
    expect(p.map((x) => x.level)).toEqual(['bad', 'warn', 'info']);
    expect(p[0]).toMatchObject({
      text: 'Payment needs a look: Order 42',
      hint: 'Paid ₹219 after the order was cancelled',
    });
    expect(p[1].hint).toContain('0012_system_watch');
  });
});

describe('system page: small helpers', () => {
  it('says how long ago in words', () => {
    expect(ago(at(0.2), NOW)).toBe('just now');
    expect(ago(at(12), NOW)).toBe('12 min ago');
    expect(ago(at(60 * 5), NOW)).toBe('5 h ago');
    expect(ago(at(60 * 24 * 3), NOW)).toBe('3 days ago');
  });
  it('accepts only ids a screen makes for itself', () => {
    expect(isDeviceId('k3j2h1g0f9e8')).toBe(true);
    for (const bad of ['short', 'UPPERCASE12', "abc'; drop table", 'x'.repeat(25), 7, null])
      expect(isDeviceId(bad)).toBe(false);
  });
  it('clips what a screen reports to a short printable text', () => {
    expect(clip('  hello\u0000\u0007 world  ', 300)).toBe('hello world');
    expect(clip('x'.repeat(500), 300)).toHaveLength(300);
    expect(clip(undefined, 10)).toBe('');
    expect(clip({ a: 1 }, 30)).toBe('[object Object]');
  });
});
