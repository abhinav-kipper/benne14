// What each timed step (`timed('area.step', …)` in lib/server.ts) is called on the owner app's
// technical page. In a file of its own so that naming a new step never reloads the shop's screens
// (lib/notscreens.ts).
export const OP_NAME: Record<string, string> = {
  'order.place': 'Placing an order',
  'order.move': 'Kitchen tap (start, ready, handed over, paid)',
  'counter.list': 'Counter app: the waiting list',
  'counter.confirm': 'Counter app: payment confirmed or customer left',
  'pay.start': 'Easebuzz: starting a payment',
  'pay.check': 'Easebuzz: checking a payment (slow or failed only)',
  'orders.list': 'Loading the live orders (slow only)',
  'menu.page': 'The menu page on a customer’s phone (slow or failed only)',
};
