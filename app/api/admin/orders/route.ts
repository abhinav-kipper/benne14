import { adminDenied } from '@/lib/admin';
import { isDay, istDay } from '@/lib/orders';
import { getStore } from '@/lib/store';
import { fail, json } from '@/lib/server';

export const dynamic = 'force-dynamic';

// One day's orders for the owner app (Orders → an earlier day), newest first: to find an order a
// customer comes back about and share its bill. Owner PIN.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const day = new URL(req.url).searchParams.get('day');
    if (!isDay(day)) return json({ error: 'Pick a date' }, 400);
    if (day > istDay()) return json({ error: 'That day has not happened yet' }, 400);
    const orders = await getStore().listRange(day, day);
    return json(orders.reverse());
  } catch (e) {
    return fail(e);
  }
}
