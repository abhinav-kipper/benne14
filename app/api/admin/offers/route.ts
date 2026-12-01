import { stampsAvailable } from '@/lib/loyalty';
import { adminDenied, cleanPrice } from '@/lib/admin';
import {
  cleanCode,
  describeCode,
  KIOSK_SWITCHES as SWITCHES,
  type DiscountCode,
  type KioskSettings,
} from '@/lib/discounts';
import { codeStats } from '@/lib/codestats';
import { addDays, isDay, istDay, type AdminEvent } from '@/lib/orders';
import { getStore } from '@/lib/store';
import { BadRequest, fail, json, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

const STATS_DAYS = 30; // how far back "how the codes did" looks

// The dashboard's Offers tab: the kiosk switches, the discount codes and how they did.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const store = getStore();
    const today = istDay();
    const from = addDays(today, -(STATS_DAYS - 1));
    const [settings, codes, orders] = await Promise.all([
      store.getSettings(),
      store.listCodes(),
      // how the codes did; the page still works when the orders cannot be read
      store.listRange(from, today).catch(() => null),
    ]);
    const stats = orders ? codeStats(orders, codes, from, today) : null;
    return json({ settings, codes, today, stampsAvailable: stampsAvailable(), stats });
  } catch (e) {
    return fail(e);
  }
}

// { settings: { codes?, phone?, cash?, card?, stamps? } } switches what the kiosk asks for.
// { code: { code, kind, value, minOrder?, maxDiscount?, expiresOn?, active?, auto? } } creates a code or replaces it.
// auto: the open offer (lib/offer.ts); only one code has it, so giving it to one takes it off the other.
// { remove: 'CODE' } deletes a code for good (past orders keep their discount and the code's name).
export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = await readJson(req);
    const store = getStore();

    if (b.settings !== undefined) {
      const s = b.settings as Record<string, unknown> | null;
      if (!s || typeof s !== 'object' || Array.isArray(s)) throw new BadRequest('Bad settings');
      const patch: Partial<KioskSettings> = {};
      for (const k of SWITCHES) {
        if (s[k] === undefined) continue;
        if (typeof s[k] !== 'boolean') throw new BadRequest(`${k} must be true or false`);
        patch[k] = s[k];
      }
      // Held back in code (lib/loyalty.ts): it cannot be switched on from any owner app, old or new.
      if (patch.stamps && !stampsAvailable()) return json({ error: 'The stamp card is not available yet.' }, 409);
      const before = await store.getSettings();
      const label = {
        codes: 'Discount codes on the kiosk',
        phone: 'Phone number on the kiosk',
        cash: 'Cash on the kiosk',
        card: 'Card on the kiosk',
        stamps: 'Stamp card on the kiosk',
      };
      const events: Omit<AdminEvent, 'at'>[] = SWITCHES.filter(
        (k) => patch[k] !== undefined && patch[k] !== before[k],
      ).map((k) => ({
        kind: 'setting',
        subject: label[k],
        before: before[k] ? 'On' : 'Off',
        after: patch[k] ? 'On' : 'Off',
      }));
      // The first time the stamp card goes on is the day cards start from; it never moves after.
      if (patch.stamps && !before.stampsSince) patch.stampsSince = istDay();
      return json({ settings: await store.saveSettings(patch, events) });
    }

    const say = (x: DiscountCode) =>
      `${describeCode(x)}${x.expiresOn ? `, until ${x.expiresOn}` : ''} · ${x.active ? 'on' : 'off'}${x.auto ? ' · on the kiosk by itself' : ''}`;

    if (b.remove !== undefined) {
      const gone = cleanCode(b.remove);
      const was = gone ? await store.getCode(gone) : null;
      if (!gone || !was) return json({ error: 'No such code' }, 404);
      await store.deleteCode(gone, { kind: 'discount', subject: gone, before: say(was), after: 'Deleted' });
      return json({ removed: gone });
    }

    const c = b.code as Record<string, unknown> | null;
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw new BadRequest('Send settings or a code');
    const code = cleanCode(c.code);
    if (!code) throw new BadRequest('A code is 3 to 16 letters and digits, like WELCOME10');
    if (c.kind !== 'percent' && c.kind !== 'flat') throw new BadRequest('Pick percent or rupees off');
    const value = cleanPrice(c.value, c.kind === 'percent' ? 'Percent' : 'Amount');
    if (value == null) throw new BadRequest('Say how much the code takes off');
    if (c.kind === 'percent' && value > 90) throw new BadRequest('A percentage code can take off 90% at most');
    const minOrder = cleanPrice(c.minOrder ?? null, 'Minimum order') ?? null;
    const maxDiscount = c.kind === 'percent' ? (cleanPrice(c.maxDiscount ?? null, 'Maximum discount') ?? null) : null;
    if (c.kind === 'flat' && (!minOrder || minOrder <= value))
      throw new BadRequest(`A ₹${value} off code needs a minimum order above ₹${value}`);
    if (c.expiresOn != null && c.expiresOn !== '' && !isDay(c.expiresOn)) throw new BadRequest('Pick a valid last day');
    if (c.active !== undefined && typeof c.active !== 'boolean') throw new BadRequest('Active must be true or false');
    if (c.auto !== undefined && typeof c.auto !== 'boolean') throw new BadRequest('Auto must be true or false');
    const was = await store.getCode(code);
    const next: DiscountCode = {
      code,
      kind: c.kind,
      value,
      minOrder,
      maxDiscount,
      expiresOn: (c.expiresOn as string) || null,
      active: (c.active as boolean | undefined) ?? true,
      // not sent = as it was (the list's own on/off switch sends the code without it)
      auto: (c.auto as boolean | undefined) ?? was?.auto ?? false,
    };
    // One open offer at a time: the store takes it off the code that had it. Say which, and note it in the history.
    const had = next.auto ? (await store.listCodes()).find((x) => x.auto && x.code !== code) : undefined;
    await store.saveCode(next, { kind: 'discount', subject: code, before: was ? say(was) : null, after: say(next) });
    if (had)
      await store
        .addEvent({ kind: 'discount', subject: had.code, before: say(had), after: say({ ...had, auto: false }) })
        .catch(() => {});
    return json({ code: next, tookFrom: had?.code ?? null });
  } catch (e) {
    return fail(e);
  }
}
