import { after } from 'next/server';
import { closeQr } from '@/lib/gateway';
import { NEXT, type OrderStatus } from '@/lib/orders';
import { getStore } from '@/lib/store';
import { fail, isOrderId, isOwner, json, notFound, readJson, staffCheck, staffDenied, timed } from '@/lib/server';

export const dynamic = 'force-dynamic';

const ALLOWED: OrderStatus[] = ['new', 'cooking', 'ready', 'handed_over', 'cancelled'];

// Kitchen: start, ready, handed over, undo, cancel an unpaid order. Owner: also "paid" (unpaid → new).
type Ctx = { params: Promise<{ id: string }> };
export const POST = (req: Request, ctx: Ctx) => timed('order.move', () => move(req, ctx));
async function move(req: Request, ctx: Ctx) {
  const pin = staffCheck(req);
  if (pin !== 'ok') return staffDenied(pin);
  try {
    const { id } = await ctx.params;
    if (!isOrderId(id)) return notFound();
    const { to, from } = (await readJson(req)) as { to?: OrderStatus; from?: OrderStatus };
    if (typeof to !== 'string' || !ALLOWED.includes(to)) return json({ error: 'Bad status' }, 400);
    if (from !== undefined && (typeof from !== 'string' || !(from in NEXT))) return json({ error: 'Bad status' }, 400);
    const store = getStore();
    // Saying an unpaid order is paid is the owner's call (owner PIN): UPI is confirmed by the payment
    // provider, card and cash at the counter by the owner. The kitchen's PIN cannot do it, so a tap
    // in the kitchen can never send an unpaid order through.
    // (The staff's counter app confirms card and cash through its own route, /api/counter.)
    const owner = isOwner(req);
    if (to === 'new' && !owner) {
      const cur = await store.getOrder(id);
      if (cur && (cur.status === 'pending_payment' || cur.status === 'awaiting_cash'))
        return json({ error: 'Only the owner app can mark an order as paid' }, 403);
    }
    // An unpaid order the owner marks paid is recorded as confirmed in the owner app (migration 0032).
    const moved = await store.setStatus(id, to, from, owner && to === 'new' ? 'owner' : undefined);
    // a cancelled UPI order's QR is closed at the gateway, so a late scan is turned away
    if (to === 'cancelled' && moved.payMethod === 'upi') after(() => closeQr(id));
    return json(moved);
  } catch (e) {
    return fail(e);
  }
}
