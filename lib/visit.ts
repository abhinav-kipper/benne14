// A kiosk visit's diary: what one customer did between "Tap to order" and the kiosk going back to
// its start (docs/visits.md). It exists to answer four questions: why orders are cancelled at the
// QR, where customers leave, whether the suggestion rows add dishes, and how long each screen takes.
// It never holds a name, a phone number or anything typed. The kiosk writes it (app/kiosk/visit.ts)
// and sends it once, when the visit is over; the server keeps only what `cleanVisit` lets through.
// Pure, so the rules can be tested without a browser or a database.

export const VISIT_SCREENS = ['menu', 'cart', 'pay', 'upi', 'counter', 'done'] as const;
export type VisitScreen = (typeof VISIT_SCREENS)[number];

// How a visit ended, as the kiosk saw it. A customer who walks away from a QR and pays a minute
// later is still "cancel" or "idle" here: whether a visit was paid is read from its orders.
export const VISIT_ENDS = ['paid', 'over', 'idle', 'cancel', 'reload'] as const;
export type VisitEnd = (typeof VISIT_ENDS)[number];

// Every kind of step, and the values it may carry. Anything else is thrown away by the server.
//   screen   a screen came up
//   add      a dish was added: from the menu, from "Anything else?" (more) or from the offer's row
//   row      one of those two rows was shown;  swipe: it was moved sideways by the customer
//   reached  the order reached the open offer
//   method   a way to pay was chosen
//   fail     placing the order was refused (the HTTP status)
//   qr       the payment screen had something to pay (milliseconds after it opened)
//   leave    the payment screen was left unpaid: other ways to pay, Cancel order, UPI was down,
//            nobody answered "Still there?" (quiet), the shop's own QR ran out (timeout)
const WORDS: Record<string, readonly string[] | 'number' | null> = {
  screen: VISIT_SCREENS,
  add: ['menu', 'more', 'offer'],
  row: ['more', 'offer'],
  swipe: ['more', 'offer'],
  reached: null,
  method: ['upi', 'card', 'cash'],
  fail: 'number',
  qr: 'number',
  leave: ['other', 'cancel', 'down', 'quiet', 'timeout'],
};
export type StepKind = 'screen' | 'add' | 'row' | 'swipe' | 'reached' | 'method' | 'fail' | 'qr' | 'leave';
export const STEP_KINDS = Object.keys(WORDS) as StepKind[];
// These are noted once a visit for each value: "the row was shown", not how many times it was drawn.
export const ONCE: readonly StepKind[] = ['row', 'swipe', 'reached'];

export interface Step {
  t: number; // seconds into the visit
  k: StepKind;
  v?: string | number;
}
export interface Visit {
  id: string; // made by the kiosk: sending a visit twice keeps one
  startedAt: string;
  secs: number; // how long it lasted
  end: VisitEnd;
  reached: VisitScreen; // the furthest screen it got to
  orders: string[]; // every order it placed, in turn (a cancelled one and its second try are both here)
  total: number; // the order's value when the visit ended, whole rupees
  items: number; // …and how many dishes were in it
  steps: Step[];
}

export const MAX_STEPS = 200;
export const MAX_VISITS = 20; // in one message from a kiosk
const MAX_SECS = 4 * 3600;
const ORDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A visit's id is the one string of the kiosk's own making that is kept, so it must look like what
// the kiosk makes (newKey in lib/client/api.ts: a uuid, or a time and a few letters on an old tablet)
// and can never be a word someone typed.
const ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{10,14}-[a-z0-9]{1,14})$/i;

const whole = (v: unknown, max: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.round(v)) : null;

export function cleanStep(s: unknown): Step | null {
  if (!s || typeof s !== 'object') return null;
  const { t, k, v } = s as { t?: unknown; k?: unknown; v?: unknown };
  const at = whole(t, MAX_SECS);
  if (at === null || typeof k !== 'string' || !Object.prototype.hasOwnProperty.call(WORDS, k)) return null;
  const allowed = WORDS[k];
  if (allowed === null) return { t: at, k: k as StepKind };
  if (allowed === 'number') {
    const n = whole(v, 3_600_000);
    return n === null ? null : { t: at, k: k as StepKind, v: n };
  }
  return typeof v === 'string' && allowed.includes(v) ? { t: at, k: k as StepKind, v } : null;
}

// What a kiosk sent, as the server will keep it; null when it is not a visit at all. A step that is
// not on the list is dropped and the rest of the visit kept.
export function cleanVisit(b: unknown, now = Date.now()): Visit | null {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const v = b as Record<string, unknown>;
  if (typeof v.id !== 'string' || !ID.test(v.id)) return null;
  const started = typeof v.startedAt === 'string' ? Date.parse(v.startedAt) : NaN;
  // a kiosk's clock can be a little off, and a visit can wait a day in a kiosk that was offline
  if (!Number.isFinite(started) || started > now + 3_600_000 || started < now - 7 * 86_400_000) return null;
  const end = VISIT_ENDS.find((e) => e === v.end);
  const secs = whole(v.secs, MAX_SECS);
  if (!end || secs === null || !Array.isArray(v.steps)) return null;
  const steps = v.steps
    .slice(0, MAX_STEPS)
    .map(cleanStep)
    .filter((s): s is Step => !!s);
  const orders = Array.isArray(v.orders)
    ? v.orders.filter((o): o is string => typeof o === 'string' && ORDER_ID.test(o)).slice(0, 10)
    : [];
  return {
    id: v.id,
    startedAt: new Date(started).toISOString(),
    secs,
    end,
    reached: furthest(steps),
    orders,
    total: whole(v.total, 1_000_000) ?? 0,
    items: whole(v.items, 1000) ?? 0,
    steps,
  };
}

// The furthest screen a visit got to. Worked out from its steps, never taken on the kiosk's word.
export function furthest(steps: Step[]): VisitScreen {
  let far = 0;
  for (const s of steps) if (s.k === 'screen') far = Math.max(far, VISIT_SCREENS.indexOf(s.v as VisitScreen));
  return VISIT_SCREENS[far];
}
