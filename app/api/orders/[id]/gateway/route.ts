import { after } from 'next/server';
import QRCode from 'qrcode';
import { easebuzzConfig, startPayment, type PaySession } from '@/lib/easebuzz';
import { instaCollectConfig, startCollect } from '@/lib/instacollect';
import { SHOP } from '@/lib/shop';
import { passing, settle } from '@/lib/gateway';
import { getStore } from '@/lib/store';
import { UPI_DOWN, UPI_UP, upiState } from '@/lib/system';
import { fail, isOrderId, json, kioskOk, notFound, paymentMode, readJson, timed } from '@/lib/server';
import { BUILD_ID } from '@/lib/version';

export const dynamic = 'force-dynamic';

// Easebuzz starts a payment once per order; asking again (a reloaded kiosk) gets the same answer
// from here for as long as the payment link lives. Per server instance: a different instance falls
// back to the shop's own QR, which still works.
type View = { kind: 'page'; url: string } | { kind: 'qr'; svg: string };
const started = new Map<string, { view: View; at: number }>();
const LINK_MS = 14 * 60_000;
const START_CALL_MS = 5000;
const RETRY_WITHIN_MS = 6000; // a first try that took longer than this is not followed by a second
const START_WITHIN_MS = 12_000; // both tries together; after this the kiosk is told UPI is down
// A QR was just made. If the log's latest word on UPI is that it failed, add that it works again,
// so the owner's alert clears now and their phone is told. Never throws.
async function noteUpiBack() {
  try {
    const store = getStore();
    if (!upiState(await store.listErrors(40)).downAt) return;
    await store.logError({ source: 'server', message: UPI_UP, detail: null, build: null, device: null });
  } catch {
    // the alert then clears by itself ten minutes after the last failure
  }
}

// The kiosk's UPI screen talks to the payment gateway through here.
//  { action: 'start' } → how to show the payment for this order:
//      { kind: 'direct' }            the shop's own QR, staff confirm (only when no gateway is configured)
//      { kind: 'down' }              the gateway did not answer: no UPI on the kiosk for now, card or cash
//      { kind: 'page', url }         Easebuzz's payment page, shown in a frame
//      { kind: 'qr', svg }           a QR we draw from Easebuzz's UPI link (seamless mode, and InstaCollect)
//  { action: 'check' } → { order, state }: asks Easebuzz whether it is paid, and if so sends the order
//      to the kitchen. The kiosk calls this every few seconds while the QR is on screen.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!isOrderId(id)) return notFound();
    const { action } = await readJson(req);
    if (action !== 'start' && action !== 'check') return json({ error: 'Bad action' }, 400);
    // Starting a payment is the kiosk's alone, so it needs the kiosk's key. "Is it paid yet?" stays
    // open to whoever holds the order's id: it changes nothing but what the gateway itself says, and
    // it is the one call a customer's payment waits on.
    if (action === 'start' && !kioskOk(req)) return json({ error: 'This screen is not set up as the kiosk' }, 401);
    // Which of the two ways of taking UPI is on, and how it starts a payment for this order.
    const mode = paymentMode();
    const pg = mode === 'easebuzz' ? easebuzzConfig() : null;
    const ic = mode === 'instacollect' ? instaCollectConfig() : null;
    const cfg = pg ?? ic;
    const order = await getStore().getOrder(id);
    if (!order) return notFound();

    if (action === 'check') {
      if (!cfg) return json({ order, state: 'waiting' });
      try {
        return json((await timed('pay.check', () => settle(id), true)) ?? { order, state: 'waiting' });
      } catch (e) {
        console.error('Easebuzz status check failed', e);
        return json({ order, state: 'waiting' }); // can't tell right now: keep waiting, the webhook may still come
      }
    }

    if (!cfg || order.payMethod !== 'upi' || order.status !== 'pending_payment') return json({ kind: 'direct' });
    const again = started.get(id);
    if (again && Date.now() - again.at < LINK_MS) return json(again.view);
    try {
      const back = new URL('/api/payments/easebuzz/return', req.url).toString();
      // A customer is waiting: each call to Easebuzz gets START_CALL_MS, and one that fails for a
      // passing reason (no answer, their server erroring) is tried once more before the kiosk is told
      // UPI is down. Asking twice is safe: the second ask finds the QR the first one made, if it did.
      const begun = Date.now();
      const once = () =>
        timed('pay.start', () =>
          ic ? startCollect({ ...ic, timeoutMs: START_CALL_MS }, order, SHOP.phone) : startPayment(pg!, order, back),
        );
      // The second try is for InstaCollect, where it is known to be safe and quick. The whole start
      // has START_WITHIN_MS: the kiosk waits a little longer than that (lib/client/api.ts), so it
      // always hears "down" from here, with the reason logged, instead of giving up on its own.
      let late: ReturnType<typeof setTimeout> | undefined;
      const tooLong = new Promise<never>((_, no) => {
        late = setTimeout(() => no(new Error('Easebuzz took too long to make the QR')), START_WITHIN_MS);
      });
      const tries = once().catch((e) => {
        if (!ic || !passing(e) || Date.now() - begun > RETRY_WITHIN_MS) throw e;
        console.error('Easebuzz start failed once, trying again', e instanceof Error ? e.message : e);
        return once();
      });
      tries.catch(() => {}); // if the deadline wins, the tries' own failure is nobody's to handle
      const s: PaySession = await Promise.race([tries, tooLong]).finally(() => clearTimeout(late));
      after(() => noteUpiBack());
      const view: View =
        s.kind === 'page'
          ? { kind: 'page', url: s.url }
          : {
              kind: 'qr',
              svg: await QRCode.toString(s.url, {
                type: 'svg',
                margin: 0,
                errorCorrectionLevel: 'M',
                color: { dark: '#1C1A15', light: '#00000000' },
              }),
            };
      started.set(id, { view, at: Date.now() });
      if (started.size > 500) started.delete(started.keys().next().value!); // bound memory
      return json(view);
    } catch (e) {
      // The gateway is down or refused. No QR from the app then (owner's call): the kiosk sends the
      // customer to card or cash, and the shop's printed QR at the counter is there for staff to use.
      console.error('Easebuzz start failed: the kiosk offers card and cash', e);
      // Easebuzz's own reason, for the owner app's technical page; marked so the owner's phone is
      // told "UPI is not working" at once (lib/system.ts)
      const why = e instanceof Error ? e : new Error(String(e));
      const marked = new Error(UPI_DOWN + why.message);
      marked.stack = why.stack;
      // written after the answer has gone, and waited for: the owner's alert hangs on this line
      after(() =>
        getStore()
          .logError({
            source: 'server',
            message: marked.message.slice(0, 300),
            detail: marked.stack?.slice(0, 2000) ?? null,
            build: BUILD_ID,
            device: null,
          })
          .catch(() => {}),
      );
      return json({ kind: 'down' });
    }
  } catch (e) {
    return fail(e);
  }
}
