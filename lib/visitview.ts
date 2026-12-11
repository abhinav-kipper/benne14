// What the owner app's Kiosk page draws from a day of visits (lib/visit.ts, lib/visitroad.ts): each
// visit as a line of coloured stretches, one sentence for how it ended, its steps in words, and
// the day by the hour. Pure, so every drawing has a test. Read by the owner app only: listed in
// lib/notscreens.ts, so changing it never reloads the shop.
import { istHour } from './orders';
import type { Visit, VisitScreen } from './visit';

// The four colours on the page. The counter (card or cash) is drawn with the QR: both are "paying".
export type Part = 'menu' | 'order' | 'pay' | 'qr';
export const PART_NAME: Record<Part, string> = { menu: 'Menu', order: 'Order', pay: 'Payment', qr: 'QR' };
const PART: Partial<Record<VisitScreen, Part>> = { menu: 'menu', cart: 'order', pay: 'pay', upi: 'qr', counter: 'qr' };
const PLACE: Record<VisitScreen, string> = {
  menu: 'the menu',
  cart: 'the order',
  pay: 'the payment choice',
  upi: 'the QR',
  counter: 'the counter',
  done: 'the order number',
};

export const isPaidVisit = (v: Visit, paidOrders: ReadonlySet<string>) =>
  v.orders.length ? v.orders.some((o) => paidOrders.has(o)) : v.end === 'paid';

// The screens of one visit in turn, each with its seconds: what the coloured line is made of.
// The order number's own screen is left out (the yellow dot stands for it).
export function stretches(v: Visit): { part: Part; secs: number }[] {
  const shown = v.steps.filter((s) => s.k === 'screen');
  const out: { part: Part; secs: number }[] = [];
  shown.forEach((s, i) => {
    const part = PART[s.v as VisitScreen];
    if (!part) return;
    const until = i + 1 < shown.length ? shown[i + 1].t : Math.max(v.secs, s.t);
    const secs = Math.max(0, until - s.t);
    const last = out[out.length - 1];
    if (last && last.part === part) last.secs += secs;
    else out.push({ part, secs });
  });
  return out;
}

const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

// One visit in a sentence, for its row in the list.
export function sayVisit(v: Visit, paid: boolean): string {
  if (paid) return `Paid ${rupees(v.total)}` + (v.orders.length > 1 ? ' · second QR' : '');
  if (v.end === 'reload') return 'Cut short: the kiosk reloaded';
  const last = [...v.steps].reverse().find((s) => s.k === 'screen')?.v as VisitScreen | undefined;
  if (v.items === 0 && (!last || last === 'menu')) return 'Looked and left';
  if (last === 'done') return 'Order number shown, not paid' + (v.total > 0 ? ` · ${rupees(v.total)}` : '');
  return `Left at ${PLACE[last ?? 'menu']}` + (v.total > 0 ? ` · ${rupees(v.total)}` : '');
}

// "1 min 39 s", "26 s"
export function span(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
// "1:42" for the big figures
export const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.round(secs) % 60).padStart(2, '0')}`;
export const waited = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export interface Told {
  t: number; // seconds into the visit
  tone: Part | 'bad' | 'paid' | 'end';
  text: string;
  sub?: string;
}
const METHOD: Record<string, string> = { upi: 'UPI', card: 'card', cash: 'cash' };
const LEAVE: Record<string, [string, string?]> = {
  other: ['Tapped "Other ways to pay"', 'that order was cancelled'],
  cancel: ['Cancelled the order'],
  down: ['UPI was not working'],
  quiet: ['Did not answer "Still there?"'],
  timeout: ['The QR ran out'],
};
const SCREEN_SAYS: Record<VisitScreen, string> = {
  menu: 'Back to the menu',
  cart: 'Opened the order',
  pay: 'Choosing how to pay',
  upi: 'Payment screen opened',
  counter: 'Sent to the counter',
  done: 'Order number shown',
};
const ADD: Record<string, string> = {
  menu: 'from the menu',
  more: 'from "Anything else?"',
  offer: 'from the offer row',
};
const ROW: Record<string, string> = { more: '"Anything else?"', offer: 'the offer row' };

// One visit, step by step, in words. Dishes added one after another from the same place are one line.
export function tell(v: Visit, paid: boolean): Told[] {
  const out: Told[] = [];
  let part: Part = 'menu';
  let adds: { from: string; n: number; line: Told } | null = null;
  let qrs = 0;
  let methods = 0;
  v.steps.forEach((s, i) => {
    if (s.k !== 'add') adds = null;
    const val = String(s.v ?? '');
    if (s.k === 'screen') {
      part = PART[s.v as VisitScreen] ?? part;
      if (s.v === 'done') return; // the last line says how it ended
      out.push({
        t: s.t,
        tone: part,
        text: i === 0 && s.v === 'menu' ? 'Tapped the screen' : SCREEN_SAYS[s.v as VisitScreen],
      });
    } else if (s.k === 'add') {
      if (adds && adds.from === val) {
        adds.n++;
        adds.line.text = `Added ${adds.n} dishes`;
      } else {
        const line: Told = { t: s.t, tone: part, text: 'Added a dish', sub: ADD[val] };
        adds = { from: val, n: 1, line };
        out.push(line);
      }
    } else if (s.k === 'swipe') out.push({ t: s.t, tone: part, text: `Swiped ${ROW[val] ?? 'a row'}` });
    else if (s.k === 'reached') out.push({ t: s.t, tone: part, text: 'The order reached the offer' });
    else if (s.k === 'method')
      out.push({ t: s.t, tone: 'pay', text: `Chose ${METHOD[val] ?? val}` + (methods++ ? ' again' : '') });
    else if (s.k === 'fail')
      out.push({ t: s.t, tone: 'bad', text: 'The order could not be placed', sub: `the server answered ${val}` });
    else if (s.k === 'qr')
      out.push({
        t: s.t,
        tone: 'qr',
        text: qrs++ ? 'Another QR shown' : 'QR shown',
        sub: typeof s.v === 'number' ? `after ${waited(s.v)}` : undefined,
      });
    else if (s.k === 'leave')
      out.push({ t: s.t, tone: 'bad', text: (LEAVE[val] ?? ['Left the payment screen'])[0], sub: LEAVE[val]?.[1] });
  });
  if (paid) out.push({ t: v.secs, tone: 'paid', text: `Paid ${rupees(v.total)}` });
  else
    out.push({
      t: v.secs,
      tone: 'end',
      text:
        v.end === 'idle'
          ? 'Walked away'
          : v.end === 'reload'
            ? 'The kiosk reloaded'
            : v.end === 'paid'
              ? 'An order number was shown, but no payment came'
              : 'Went back to the start',
      sub: v.total > 0 ? `${rupees(v.total)} in the order` : undefined,
    });
  return out;
}

// Visits by the hour they began (India time): how many ended paid and how many did not. Every hour
// from the first with a visit to the last is there, so a quiet hour shows as a gap.
export function byHour(
  visits: Visit[],
  paidOrders: ReadonlySet<string>,
): { hour: number; paid: number; left: number }[] {
  const at = new Map<number, { paid: number; left: number }>();
  for (const v of visits) {
    if (v.end === 'reload') continue;
    const h = istHour(v.startedAt);
    const row = at.get(h) ?? { paid: 0, left: 0 };
    if (isPaidVisit(v, paidOrders)) row.paid++;
    else row.left++;
    at.set(h, row);
  }
  if (!at.size) return [];
  const hours = [...at.keys()];
  const out = [];
  for (let h = Math.min(...hours); h <= Math.max(...hours); h++)
    out.push({ hour: h, ...(at.get(h) ?? { paid: 0, left: 0 }) });
  return out;
}

// Every wait for a QR in these visits, in milliseconds, quickest first.
export const qrWaits = (visits: Visit[]): number[] =>
  visits
    .flatMap((v) => v.steps.filter((s) => s.k === 'qr' && typeof s.v === 'number').map((s) => s.v as number))
    .sort((a, b) => a - b);
