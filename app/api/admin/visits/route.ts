import { adminDenied } from '@/lib/admin';
import { addDays, isPaid, istDay } from '@/lib/orders';
import { dayStartIso } from '@/lib/seen';
import { fail, json } from '@/lib/server';
import { getStore } from '@/lib/store';
import { road } from '@/lib/visitroad';

export const dynamic = 'force-dynamic';

// One day of kiosk visits for the owner app: each visit's diary and the day's numbers
// (lib/visit.ts, lib/visitroad.ts). ?day=2026-12-10, today when left out. No customer details are
// in a visit: a time, screens, taps of a few known kinds and the order's value.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const asked = new URL(req.url).searchParams.get('day') ?? '';
    const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : istDay();
    const store = getStore();
    const until = dayStartIso(addDays(day, 1));
    const visits = (await store.listVisits(dayStartIso(day))).filter((v) => v.startedAt < until);
    // Was an order the kiosk gave up on paid after all? Ask the order itself (only for those visits).
    const open = [...new Set(visits.filter((v) => v.end !== 'paid').flatMap((v) => v.orders))].slice(0, 200);
    const paid = new Set<string>();
    await Promise.all(
      open.map(async (id) => {
        const o = await store.getOrder(id).catch(() => null);
        if (o && isPaid(o)) paid.add(id);
      }),
    );
    return json({ day, road: road(visits, paid), visits });
  } catch (e) {
    return fail(e);
  }
}
