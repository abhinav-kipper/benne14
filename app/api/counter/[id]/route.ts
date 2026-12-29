import { after } from 'next/server';
import { counterDoneNote, isAtCounter, waitingAtCounter } from '@/lib/counter';
import { pushToAll } from '@/lib/push';
import { getStore } from '@/lib/store';
import { fail, isOrderId, json, notFound, readJson, staffCheck, staffDenied, timed } from '@/lib/server';

export const dynamic = 'force-dynamic';

// From the staff's counter app: "paid" confirms a card or cash payment and sends the order to the
// kitchen; "left" cancels it (the customer went without paying). Kitchen (staff) PIN: the owner's
// call (2026-12-28), as the counter is staffed by the kitchen. Only card and cash orders waiting at
// the counter, never UPI (Easebuzz confirms those). The request carries the amount the staff saw,
// and is refused if the order's is different. The order records that the counter app did it
// (migration 0032), and the owner's phone is told.
type Ctx = { params: Promise<{ id: string }> };
export const POST = (req: Request, ctx: Ctx) => timed('counter.confirm', () => confirm(req, ctx));
async function confirm(req: Request, ctx: Ctx) {
  const pin = staffCheck(req);
  if (pin !== 'ok') return staffDenied(pin);
  try {
    const { id } = await ctx.params;
    if (!isOrderId(id)) return notFound();
    const { action, total } = await readJson(req);
    if (action !== 'paid' && action !== 'left') return json({ error: 'Bad action' }, 400);
    if (typeof total !== 'number' || !Number.isInteger(total) || total < 0) return json({ error: 'Bad amount' }, 400);
    const store = getStore();
    const order = await store.getOrder(id);
    if (!order) return notFound();
    if (!isAtCounter(order)) return json({ error: `Order ${order.token} is no longer waiting at the counter` }, 409);
    if (order.total !== total)
      return json({ error: `Order ${order.token} is ₹${order.total}, not ₹${total}. Look again.` }, 409);
    const moved = await store.setStatus(id, action === 'paid' ? 'new' : 'cancelled', 'awaiting_cash', 'counter');
    after(() => pushToAll(store, counterDoneNote(moved, action)).catch(() => {}));
    // the list as it is now, for the phone; if it cannot be read, the confirm still stands
    const waiting = await store.listLive().then(waitingAtCounter, () => null);
    return json({ done: action, token: moved.token, waiting });
  } catch (e) {
    return fail(e);
  }
}
