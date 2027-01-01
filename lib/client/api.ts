// What the kiosk, kitchen, TV and phone bill ask the server.
import type { DiscountRule, KioskSays } from '../discounts';
import type { StampCard } from '../loyalty';
import type { BillCard } from '../stamps';
import type { CartLine } from '../pricing';
import type { Overrides } from '../menu';
import type { Order, OrderStatus, OrderType, PayMethod } from '../orders';
import { ApiError, call, callList, callOrder, callPayCheck } from './http';
import { keep, kept } from './keep';

// direct: the shop's own QR, staff confirm (only when no gateway is set up). page: the gateway's
// payment page in a frame. qr: a QR drawn from the gateway's UPI link; those two confirm by
// themselves. down: the gateway is not answering, so the kiosk offers card and cash instead.
export type GatewayView =
  { kind: 'direct' } | { kind: 'page'; url: string } | { kind: 'qr'; svg: string } | { kind: 'down' };

const KIOSK_KEY = 'benne14.kioskKey';
export function kioskHeader(): Record<string, string> {
  try {
    const k = localStorage.getItem(KIOSK_KEY);
    return k ? { 'x-kiosk-key': k } : {};
  } catch {
    return {};
  }
}

// May this device be offered the kiosk's set-up pad? A stranger's phone that opens /kiosk is told
// there is nothing there. The pad is for: the set-up address (/kiosk?setup), a device that was set up
// as the kiosk before (its key, or the mark kept below with a cookie copy, so a tablet whose storage
// was emptied or whose PIN was changed is asked again as it always was), the kiosk installed as an
// app, and any screen as large as a tablet (so the shop's own tablet is never left at a dead end). Hiding the pad is tidiness, not the lock: the lock is the PIN and its wrong-try limit.
const WAS_KIOSK = 'benne14.wasKiosk';
const WAS_KIOSK_COOKIE = 'b14wk';
export function markKiosk() {
  keep(WAS_KIOSK, WAS_KIOSK_COOKIE, '1');
}
export function mayBeKiosk(): boolean {
  try {
    if (new URLSearchParams(location.search).has('setup')) return true;
    if (matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) return true;
    // A screen the size of a tablet may be the shop's own, wiped clean: staff must find the PIN pad
    // they know there, with nothing to read or remember. A customer's phone is narrower than this.
    if (Math.min(screen.width, screen.height) >= 600) return true;
  } catch {
    // an old browser without one of these: the checks below still run
  }
  try {
    return !!kept(WAS_KIOSK, WAS_KIOSK_COOKIE).value || !!localStorage.getItem(KIOSK_KEY);
  } catch {
    return true; // storage cannot be read at all: never hide the pad from what may be the shop's tablet
  }
}

// What a screen that holds the staff PIN sends with it: the PIN, and the key this device was given
// when the PIN was last typed or checked here (kept like the PIN, with a cookie copy). The key keeps
// the kitchen working while the shop's address is locked out for somebody's wrong PINs.
const STAFF_KEY = 'benne14.staffKey';
const STAFF_KEY_COOKIE = 'b14sk';
let staffKey: string | null | undefined; // read once: the kitchen sends it with every check for orders
export function staffHeaders(pin: string): Record<string, string> {
  if (staffKey === undefined) {
    try {
      staffKey = kept(STAFF_KEY, STAFF_KEY_COOKIE).value;
    } catch {
      staffKey = null; // no storage: the PIN goes alone
    }
  }
  return staffKey ? { 'x-staff-pin': pin, 'x-staff-key': staffKey } : { 'x-staff-pin': pin };
}
function keepStaffKey(k: string) {
  staffKey = k;
  keep(STAFF_KEY, STAFF_KEY_COOKIE, k);
}

// An order's stamp card must look like one: an answer of any other shape is a failed request, and
// the bill then shows no card, instead of a card drawn from nothing.
function billCardOf(c: unknown): BillCard {
  const b = c as Partial<Extract<BillCard, { state: 'card' }>> | { state?: 'off' | 'nophone' } | null;
  const ok =
    !!b &&
    typeof b === 'object' &&
    (b.state === 'off' || b.state === 'nophone' || (b.state === 'card' && typeof b.have === 'number'));
  if (!ok) throw new ApiError('Bad card', 502);
  return c as BillCard;
}

export const api = {
  placeOrder: (b: {
    key: string;
    type: OrderType;
    name: string | null;
    payMethod: PayMethod;
    lines: CartLine[];
    code?: string | null;
    phone?: string | null;
    expectTotal?: number; // the total the customer was shown; the server refuses if its own differs
    offers?: boolean; // the stamp card's tick box: offers on WhatsApp too
    bill?: boolean; // the number was typed under "Get your bill on WhatsApp"
    reward?: boolean; // the kiosk showed the stamp card's free dish; the server refuses if it cannot add it
  }) => callOrder<Order>('/api/orders', { method: 'POST', body: JSON.stringify(b), headers: kioskHeader() }),
  // A test run's checkout: the same cart, with the staff PIN typed at the pay step. No payment follows.
  placeTestOrder: (
    b: {
      key: string;
      type: OrderType;
      name: string | null;
      lines: CartLine[];
      code?: string | null;
      expectTotal?: number;
    },
    pin: string,
  ) =>
    callOrder<Order>('/api/test-orders', {
      method: 'POST',
      body: JSON.stringify(b),
      headers: { ...kioskHeader(), 'x-staff-pin': pin },
    }),
  // What the cart asks for (the owner's switches), and whether a code works for this cart.
  // enrolled: is this tablet set up as the shop's kiosk (see lib/kioskkey.ts)?
  kiosk: () => call<KioskSays & { enrolled: boolean }>('/api/kiosk', { headers: kioskHeader() }),
  // Staff set this tablet up as the kiosk: the PIN is typed once and the tablet keeps a key.
  enrolKiosk: async (pin: string) => {
    const { key } = await call<{ key: string }>('/api/kiosk', { method: 'POST', headers: { 'x-staff-pin': pin } });
    try {
      localStorage.setItem(KIOSK_KEY, key);
    } catch {
      // no storage: the tablet will ask again after a reload
    }
    markKiosk();
  },
  // The stamp card: a number's card for the kiosk's cart, and an order's card for the phone bill
  // (which may also give a number for today's order that has none).
  card: async (phone: string) => {
    const c = await call<Pick<StampCard, 'have' | 'rewardDue' | 'today'>>(`/api/card?phone=${phone}`, {
      headers: kioskHeader(),
    });
    if (!c || typeof c.have !== 'number' || typeof c.rewardDue !== 'boolean') throw new ApiError('Bad card', 502);
    return c;
  },
  billCard: async (id: string) => billCardOf(await call<unknown>(`/api/orders/${id}/card`)),
  keepCard: async (id: string, phone: string, offers: boolean) =>
    billCardOf(
      await call<unknown>(`/api/orders/${id}/card`, { method: 'POST', body: JSON.stringify({ phone, offers }) }),
    ),
  pinDigits: () => call<{ staffDigits: number; ownerDigits: number }>('/api/staff'),
  popular: () => call<{ ids: string[] }>('/api/popular'),
  checkCode: (code: string, lines: CartLine[]) =>
    call<{ rule: DiscountRule; amount: number; short: number }>('/api/discounts/check', {
      method: 'POST',
      body: JSON.stringify({ code, lines }),
    }),
  order: (id: string) => callOrder<Order>(`/api/orders/${id}`),
  // The full lists are for the kitchen and the owner app: they need the PIN (the owner's works too).
  live: (pin: string) => callList<Order>('/api/orders', { headers: staffHeaders(pin) }),
  today: (pin: string) => callList<Order>('/api/orders?view=today', { headers: staffHeaders(pin) }),
  // The TV's list: open, and only what the wall shows (lib/wall.ts). Its ids are stand-ins.
  wall: () => callList<Order>('/api/orders?view=board'),
  collected: () => callList<{ id: string; token: string; auto?: boolean }>('/api/orders?view=collected'),
  menu: () => call<Overrides>('/api/menu'),
  checkPin: async (pin: string, who: 'staff' | 'owner' = 'staff') => {
    const r = await call<{ ok: true; key?: string }>(`/api/staff${who === 'owner' ? '?for=owner' : ''}`, {
      method: 'POST',
      headers: staffHeaders(pin),
    });
    if (typeof r.key === 'string') keepStaffKey(r.key);
    return r;
  },
  // A screen that holds a PIN asks for its key each time it loads (one request): a tablet from
  // before these keys existed gets one, and a key made worthless meanwhile is replaced. False when
  // it could not be had just now; the PIN works without it, and the screen asks again later.
  knowDevice: async (pin: string): Promise<boolean> => {
    try {
      return typeof (await api.checkPin(pin)).key === 'string';
    } catch {
      return false;
    }
  },
  // Only the kiosk that placed the order cancels it or says "I've paid": its key goes along.
  claim: (id: string, action: 'paid' | 'cancel') =>
    callOrder<Order>(`/api/orders/${id}/claim`, {
      method: 'POST',
      body: JSON.stringify({ action }),
      headers: kioskHeader(),
    }),
  mockPay: (id: string) => callOrder<Order>(`/api/orders/${id}/pay`, { method: 'POST' }),
  // The payment gateway, for the kiosk's UPI screen: how to show this order's payment, and "is it paid yet?"
  gatewayStart: (id: string) =>
    // 16 s: the server may try Easebuzz twice, and answers "down" itself after twelve seconds at most
    call<GatewayView>(`/api/orders/${id}/gateway`, {
      method: 'POST',
      body: JSON.stringify({ action: 'start' }),
      headers: kioskHeader(),
      timeoutMs: 16_000,
    }),
  gatewayCheck: (id: string) =>
    callPayCheck<{ order: Order; state: 'paid' | 'failed' | 'waiting' | 'problem'; gatewayStatus?: string }>(
      `/api/orders/${id}/gateway`,
      {
        method: 'POST',
        body: JSON.stringify({ action: 'check' }),
        headers: kioskHeader(),
      },
    ),
  // `from` = the status this screen shows; the server refuses (409) if another screen changed it first.
  // `from` = the count this screen showed before the tap; refused (409) if another screen changed it first.
  setGiven: (id: string, line: number, count: number, pin: string, from?: number) =>
    callOrder<Order>(`/api/orders/${id}/given`, {
      method: 'POST',
      body: JSON.stringify({ line, count, from }),
      headers: staffHeaders(pin),
    }),
  setStatus: (id: string, to: OrderStatus, pin: string, from?: OrderStatus) =>
    callOrder<Order>(`/api/orders/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ to, from }),
      headers: staffHeaders(pin),
    }),
};

export const newKey = () =>
  crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
