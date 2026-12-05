import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LINES } from '@/lib/closing';
import { closingWatch } from '@/lib/closing-load';
import { priceOrder } from '@/lib/pricing';
import { vapid } from '@/lib/push';
import { MemoryStore } from '@/lib/store/memory';
import { alertChanges, isPushEndpoint, worthAPush, type Problem } from '@/lib/system';
import { systemReport, watch } from '@/lib/watch';

const prob = (key: string, level: Problem['level'] = 'bad'): Problem => ({ key, level, text: key });
const phone = (n: number) => ({
  endpoint: `https://phone${n}.push.invalid/abc`,
  p256dh: 'p'.repeat(40),
  auth: 'a'.repeat(20),
});
const serverErrors = async (s: MemoryStore, n: number) => {
  for (let i = 0; i < n; i++)
    await s.logError({ source: 'server', message: `boom ${i}`, detail: null, build: 'v', device: null });
};

describe('alerts to the owner’s phone', () => {
  it('wakes the phone for what may be losing orders or money, and for a silent screen, not for housekeeping', () => {
    expect(worthAPush(prob('pay:2026', 'bad'))).toBe(true);
    expect(worthAPush(prob('silent:board', 'warn'))).toBe(true);
    expect(worthAPush(prob('old:kiosk', 'warn'))).toBe(false);
    expect(worthAPush(prob('test', 'info'))).toBe(false);
  });

  it('knows what is new and what has gone since the last check', () => {
    const c = alertChanges([prob('silent:kiosk'), prob('errors')], [{ key: 'errors' }, { key: 'pay:1' }]);
    expect(c.fresh.map((p) => p.key)).toEqual(['silent:kiosk']);
    expect(c.gone).toEqual(['pay:1']);
  });

  it('announces a problem once, to every phone, and not again while it lasts', async () => {
    const s = new MemoryStore();
    await s.saveSub(phone(1));
    await s.saveSub(phone(2));
    expect(await watch(s)).toMatchObject({ fresh: 0, pushed: 0 }); // nothing wrong, nothing sent
    await serverErrors(s, 3);
    expect(await watch(s)).toMatchObject({ fresh: 1, pushed: 2 });
    expect(await watch(s)).toMatchObject({ fresh: 0, pushed: 0 });
    const open = (await s.listAlerts()).filter((a) => !a.clearedAt);
    expect(open).toEqual([
      expect.objectContaining({ key: 'errors', level: 'bad', text: '3 errors in the last 15 minutes' }),
    ]);
  });

  it('two servers noticing the same problem open one alert between them', async () => {
    const s = new MemoryStore();
    const a = { key: 'silent:kiosk', level: 'bad' as const, text: 'Kiosk has been silent', hint: null };
    expect(await s.openAlert(a)).toBe(true);
    expect(await s.openAlert(a)).toBe(false);
    await s.clearAlerts(['silent:kiosk']);
    expect((await s.listAlerts())[0].clearedAt).not.toBeNull();
    expect(await s.openAlert(a)).toBe(true); // it came back: that is news again
  });

  it('with no phone subscribed the alert is still recorded for the System page', async () => {
    const s = new MemoryStore();
    await serverErrors(s, 3);
    expect(await watch(s)).toMatchObject({ fresh: 1, pushed: 0 });
    expect(await s.listAlerts()).toHaveLength(1);
  });

  it('makes its signing keys once and keeps them', async () => {
    const s = new MemoryStore();
    const k = await vapid(s);
    expect(k.publicKey.length).toBeGreaterThan(80);
    expect(JSON.parse((await s.getKey('vapid'))!).privateKey).toBe(k.privateKey);
    expect(await s.setKeyOnce('vapid', 'something else')).toContain(k.publicKey); // the first value stays
  });

  it('sends only to real push services, never to an address somebody made up', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://db5p.notify.windows.com/w/?token=abc',
      'https://phone1.push.invalid/abc',
    ])
      expect(isPushEndpoint(ok), ok).toBe(true);
    for (const bad of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://evil.example/fcm.googleapis.com',
      'https://fcm.googleapis.com.evil.example/x',
      'https://localhost/x',
      'https://169.254.169.254/latest/meta-data',
      'not a url',
      7,
      null,
    ])
      expect(isPushEndpoint(bad), String(bad)).toBe(false);
  });
});

describe('when a silent screen is worth an alert', () => {
  afterEach(() => vi.useRealTimers());
  const silent = async (s: MemoryStore) =>
    (await systemReport(s)).problems.map((p) => p.key).filter((k) => k.startsWith('silent:'));

  it('the shop’s screens are watched from noon to closing, IST: an hour before the shop opens at 1 pm', async () => {
    vi.useFakeTimers();
    const s = new MemoryStore();
    vi.setSystemTime(new Date('2026-12-04T22:00:00+05:30')); // last night, the kiosk was last heard from
    await s.beat({ id: 'k1', kind: 'kiosk', screen: null, build: 'v' });
    await s.markDevice('k1', true);
    vi.setSystemTime(new Date('2026-12-05T11:59:00+05:30'));
    expect(await silent(s)).toEqual([]);
    vi.setSystemTime(new Date('2026-12-05T12:00:00+05:30'));
    expect(await silent(s)).toEqual(['silent:kiosk']);
    vi.setSystemTime(new Date('2026-12-05T22:59:00+05:30'));
    expect(await silent(s)).toEqual(['silent:kiosk']);
    vi.setSystemTime(new Date('2026-12-05T23:00:00+05:30'));
    expect(await silent(s)).toEqual([]);
    // a weekday closes at 10 pm (owner, 2026-12-05)
    vi.setSystemTime(new Date('2026-12-07T21:59:00+05:30'));
    expect(await silent(s)).toEqual(['silent:kiosk']);
    vi.setSystemTime(new Date('2026-12-07T22:00:00+05:30'));
    expect(await silent(s)).toEqual([]);
  });
});

describe('the closing checklist’s notifications', () => {
  afterEach(() => vi.useRealTimers());
  const paidOrder = async (s: MemoryStore, handed = true) => {
    const o = await s.placeOrder({
      key: `closing-${Math.random().toString(36).slice(2)}`,
      type: 'takeaway',
      customerName: null,
      payMethod: 'cash',
      priced: priceOrder([{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }]),
    });
    await s.setStatus(o.id, 'new');
    if (handed) for (const to of ['cooking', 'ready', 'handed_over'] as const) await s.setStatus(o.id, to);
  };

  it('sends "closing time" once from 15 minutes before closing, then "not finished" once, to every phone', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T14:00:00+05:30')); // a Monday: closes at 10 pm
    const s = new MemoryStore();
    await s.saveSub(phone(1));
    await paidOrder(s);
    await paidOrder(s, false); // still in the kitchen
    vi.setSystemTime(new Date('2026-12-07T21:44:00+05:30'));
    expect(await closingWatch(s)).toBe(0);
    vi.setSystemTime(new Date('2026-12-07T21:45:00+05:30'));
    expect(await closingWatch(s)).toBe(1);
    expect(await closingWatch(s)).toBe(0); // once
    expect(await s.closingSent('2026-12-07')).toEqual(['start']);
    vi.setSystemTime(new Date('2026-12-07T22:31:00+05:30'));
    expect(await closingWatch(s)).toBe(1);
    expect(await closingWatch(s)).toBe(0);
    vi.setSystemTime(new Date('2026-12-08T09:00:00+05:30'));
    expect(await closingWatch(s)).toBe(0); // next morning: nothing
  });

  it('sends nothing on a day with no orders, or once every line is done', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T21:50:00+05:30'));
    const shut = new MemoryStore();
    await shut.saveSub(phone(1));
    expect(await closingWatch(shut)).toBe(0);

    const s = new MemoryStore();
    await s.saveSub(phone(1));
    await paidOrder(s);
    await s.setQuietDay('2026-12-07', true);
    for (const l of DEFAULT_LINES)
      await s.tickClosing('2026-12-07', { lineId: l.id, by: 'Papa', at: new Date().toISOString() });
    expect(await closingWatch(s)).toBe(0);
    vi.setSystemTime(new Date('2026-12-07T22:40:00+05:30'));
    expect(await closingWatch(s)).toBe(0);
    expect(await s.closingSent('2026-12-07')).toEqual([]);
  });

  it('reads nothing from the database outside the send window', async () => {
    vi.useFakeTimers();
    // every store call throws: outside the window none may be made
    const none = new Proxy({} as MemoryStore, {
      get: (_, k) => (k === 'then' ? undefined : () => Promise.reject(new Error(`read ${String(k)}`))),
    });
    for (const t of ['2026-12-07T13:00:00', '2026-12-07T21:44:00', '2026-12-08T00:00:00', '2026-12-08T05:00:00']) {
      vi.setSystemTime(new Date(`${t}+05:30`));
      expect(await closingWatch(none)).toBe(0);
    }
    vi.setSystemTime(new Date('2026-12-07T21:45:00+05:30')); // inside: it does read
    await expect(closingWatch(none)).rejects.toThrow(/read/);
  });

  it('once both notifications have gone, reads only what was sent and nothing else', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T22:40:00+05:30'));
    const s = new MemoryStore();
    await s.markClosingSent('2026-12-07', 'start');
    await s.markClosingSent('2026-12-07', 'late');
    const called: string[] = [];
    const watched = new Proxy(s, {
      get: (t, k) => {
        const f = Reflect.get(t, k);
        return typeof f === 'function'
          ? (...a: unknown[]) => {
              called.push(String(k));
              return f.apply(t, a);
            }
          : f;
      },
    });
    expect(await closingWatch(watched)).toBe(0);
    expect(called).toEqual(['closingSent']);
  });
});
