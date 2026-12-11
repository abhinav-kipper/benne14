import { adminDenied } from '@/lib/admin';
import { addDays, isPaid, istDay } from '@/lib/orders';
import { dayStartIso } from '@/lib/seen';
import { fail, json } from '@/lib/server';
import { getStore } from '@/lib/store';
import { road } from '@/lib/visitroad';

export const dynamic = 'force-dynamic';

// One day of kiosk visits for the owner app: each visit's diary and the day's numbers
// (lib/visit.ts, lib/visitroad.ts). ?day=2026-12-10, today when left out; &days=7 for that day and
// the six before it. No customer details are in a visit: a time, screens, taps of a few known
// kinds and the order's value. `paid` names the orders, among these visits', that were paid.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const asked = new URL(req.url).searchParams.get('day') ?? '';
    const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : istDay();
    const store = getStore();
    const until = dayStartIso(addDays(day, 1));
    const days = new URL(req.url).searchParams.get('days') === '7' ? 7 : 1;
    const visits = await store.listVisits(dayStartIso(addDays(day, 1 - days)), until);
    // Was each visit paid? The order itself says, not the kiosk: a QR left unpaid may have been paid
    // a minute later. The days' orders are read once, as Reports reads them (a visit begun just
    // before midnight may have ordered just after, so the next day is read too); an order outside
    // them is asked for by itself. A read that fails fails the page: it must never read as "unpaid".
    const ids = new Set(visits.flatMap((v) => v.orders));
    const paid = new Set<string>();
    if (ids.size) {
      const found = new Set<string>();
      for (const o of await store.listRange(addDays(day, 1 - days), addDays(day, 1))) {
        if (!ids.has(o.id)) continue;
        found.add(o.id);
        if (isPaid(o)) paid.add(o.id);
      }
      for (const id of [...ids].filter((i) => !found.has(i)).slice(0, 40)) {
        const o = await store.getOrder(id);
        if (o && isPaid(o)) paid.add(id);
      }
    }
    return json({ day, days, road: road(visits, paid), visits, paid: [...paid] });
  } catch (e) {
    return fail(e);
  }
}
