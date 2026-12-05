import { adminDenied } from '@/lib/admin';
import { addDays, counts, isDay, istDay } from '@/lib/orders';
import { getStore } from '@/lib/store';
import { fail, json } from '@/lib/server';

export const dynamic = 'force-dynamic';

// Owner app → Money, the calendar of a month (?month=YYYY-MM): `added`, the days with a purchase;
// `missed`, the past days with orders that count but nothing added and not marked "nothing bought".
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const month = new URL(req.url).searchParams.get('month') ?? '';
    const from = `${month}-01`;
    if (!/^\d{4}-\d{2}$/.test(month) || !isDay(from)) return json({ error: 'Bad month' }, 400);
    const to = addDays(addDays(from, 31).slice(0, 8) + '01', -1);
    const store = getStore();
    const [orders, spends, quiet] = await Promise.all([
      store.listRange(from, to),
      store.listSpends(from, to),
      store.listQuietDays(from, to),
    ]);
    const today = istDay();
    const added = [...new Set(spends.map((s) => s.day))].sort();
    const skip = new Set([...added, ...quiet]);
    const missed = [...new Set(orders.filter(counts).map((o) => o.tokenDay))]
      .filter((d) => d < today && !skip.has(d))
      .sort();
    return json({ added, missed });
  } catch (e) {
    return fail(e);
  }
}
