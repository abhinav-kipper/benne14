// The staff's counter app (/counter, docs/counter.md): its one job is confirming card and cash
// payments at the counter, or cancelling an order whose customer left. What it is sent is only what
// its list draws: no dishes, no prices, no tax, nothing about other orders.
import type { Order } from './orders';

export type CounterOrder = Pick<
  Order,
  'id' | 'token' | 'customerName' | 'type' | 'total' | 'itemCount' | 'createdAt'
> & {
  payMethod: 'card' | 'cash';
};
export type CounterAction = 'paid' | 'left';

const atCounter = (o: Order): o is Order & { payMethod: 'card' | 'cash' } =>
  o.status === 'awaiting_cash' && (o.payMethod === 'card' || o.payMethod === 'cash') && !o.test;

// Card and cash orders waiting at the counter, oldest first (the customer who has waited longest).
export function waitingAtCounter(orders: Order[]): CounterOrder[] {
  return orders
    .filter(atCounter)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((o) => ({
      id: o.id,
      token: o.token,
      customerName: o.customerName,
      type: o.type,
      payMethod: o.payMethod,
      total: o.total,
      itemCount: o.itemCount,
      createdAt: o.createdAt,
    }));
}
export const isAtCounter = atCounter;

// The words on an order's button and its check, with the amount in each.
export function counterAsk(o: Pick<CounterOrder, 'payMethod' | 'total'>) {
  const r = `₹${o.total}`;
  return o.payMethod === 'cash'
    ? {
        button: `Got ${r} cash`,
        sub: 'Tap to confirm and send to the kitchen',
        question: `Got ${r} in cash?`,
        yes: `Yes, ${r} received`,
      }
    : {
        button: `Card paid ${r}`,
        sub: 'Tap when the machine says approved',
        question: `Card payment of ${r} approved?`,
        yes: `Yes, ${r} approved`,
      };
}

// The note on the owner's phone when staff confirm a payment or cancel an order on the counter app.
export function counterDoneNote(o: Pick<Order, 'id' | 'token' | 'total' | 'payMethod'>, action: CounterAction) {
  const how = o.payMethod === 'card' ? 'card' : 'cash';
  return action === 'paid'
    ? {
        title: `Order ${o.token}: ₹${o.total} ${how} confirmed`,
        body: 'On the counter app, by staff.',
        tag: `counter-${o.id}`,
      }
    : {
        title: `Order ${o.token} cancelled: customer left`,
        body: `₹${o.total} ${how} was not paid. On the counter app, by staff.`,
        tag: `counter-${o.id}`,
      };
}
