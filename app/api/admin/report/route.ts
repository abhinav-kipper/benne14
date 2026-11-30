import { adminDenied, rangeOf } from '@/lib/admin';
import { addDays, istDay } from '@/lib/orders';
import { previousPeriod, summarize, weekAgo } from '@/lib/reports';
import { getStore } from '@/lib/store';
import { fail, json } from '@/lib/server';

export const dynamic = 'force-dynamic';

// Takings, dishes, busy hours and GST for ?from&to (IST days), plus the same-length period before it.
// For a single day it also says what the same weekday a week earlier took (by this time, if it is today).
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const { from, to } = rangeOf(req);
    const prev = previousPeriod(from, to);
    const then = addDays(from, -7);
    const [orders, lastWeek] = await Promise.all([
      getStore().listRange(prev.from, to),
      from === to ? getStore().listRange(then, then) : null,
    ]);
    const cur = orders.filter((o) => o.tokenDay >= from);
    const old = orders.filter((o) => o.tokenDay < from);
    return json({
      from,
      to,
      current: summarize(cur, from, to),
      previous: { ...prev, summary: summarize(old, prev.from, prev.to) },
      ...(lastWeek && { weekAgo: weekAgo(lastWeek, from, from === istDay() ? new Date().toISOString() : undefined) }),
    });
  } catch (e) {
    return fail(e);
  }
}
