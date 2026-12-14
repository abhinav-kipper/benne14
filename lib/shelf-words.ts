// What the Store and Fridge pages say (lib/shelf.ts): amounts in words, a dated entry, Benne's lines
// and the Today row. Short and plain: one thing to do, then the next.
import type { Recent, Say, StoreView, ThingView, Unit } from './shelf';
import { SHELVES, TAPES, WEEKDAYS, URGENT_DAYS } from './shelf';

// 1500 g → "1.5 kg", 2000 g → "2 kg", 600 g → "600 g", 8000 ml → "8 L"; pieces as they are.
export function qtyWords(q: number, unit: Unit): string {
  if (unit === 'pc') return String(q);
  const big = unit === 'g' ? 'kg' : 'L';
  if (q < 1000) return `${q} ${unit}`;
  const rest = q % 1000;
  const whole = (q - rest) / 1000;
  return rest ? `${whole}.${String(rest).padStart(3, '0').replace(/0+$/, '')} ${big}` : `${whole} ${big}`;
}

const DONE: Record<Recent['kind'], string> = { count: 'Counted', bought: 'Bought', made: 'Made', threw: 'Threw away' };
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Sun 13 Dec", in India's time
export function dateWords(iso: string): string {
  const d = new Date(Date.parse(iso) + 5.5 * 3600_000);
  return `${SHORT_DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
// "Counted 130 · Sun 13 Dec · Papa", "Bought 500 · ₹450 · Fri 11 Dec"
export function entryWords(r: Recent, unit: Unit): string {
  return [
    `${DONE[r.kind]} ${qtyWords(r.qty, unit)}`,
    r.paid !== null ? `₹${r.paid.toLocaleString('en-IN')}` : null,
    dateWords(r.at),
    r.by,
  ]
    .filter(Boolean)
    .join(' · ');
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const runs = (name: string) => (/s$/i.test(name) ? 'run' : 'runs');
const things = (v: StoreView, area: 'store' | 'fridge') =>
  v.shelves.filter((s) => s.area === area).flatMap((s) => s.things);
const urgent = (v: StoreView) =>
  things(v, 'store')
    .filter((t): t is ThingView & { daysLeft: number } => t.daysLeft !== null && t.daysLeft <= URGENT_DAYS)
    .sort((a, b) => a.daysLeft - b.daysLeft);
const when = (t: ThingView & { daysLeft: number }) => (t.daysLeft === 0 ? 'today' : `on ${t.runsOut}`);

export function storeSay(v: StoreView): Say {
  const store = v.shelves.filter((s) => s.area === 'store');
  if (!v.setup.store) {
    const done = store.filter((s) => s.done).length;
    const next = store.find((s) => !s.done)!.name;
    return done
      ? { lead: `${done} of ${store.length} shelves.`, rest: `Next: ${next}.`, small: '' }
      : { lead: "Let's fill the store.", rest: `Start with ${next}.`, small: '' };
  }
  const u = urgent(v);
  if (u.length) {
    const [t, ...more] = u;
    return {
      lead: `${t.name} ${runs(t.name)} out ${when(t)}.`,
      rest: t.get ? `Buy ${qtyWords(t.get, t.unit)} today.` : 'Buy more today.',
      small: more.length
        ? `Then ${more
            .slice(0, 2)
            .map((x) => lower(x.name))
            .join(' and ')}.`
        : '',
    };
  }
  if (!things(v, 'store').some((t) => t.perDay !== null))
    return { lead: 'The store is counted.', rest: "Days left show after next Sunday's count.", small: '' };
  return { lead: 'All good.', rest: 'Nothing runs out this week.', small: '' };
}

export function fridgeSay(v: StoreView): Say {
  const fridge = v.shelves.filter((s) => s.area === 'fridge');
  if (!v.setup.fridge) {
    const done = fridge.filter((s) => s.done).length;
    const next = fridge.find((s) => !s.done)!.name;
    return done
      ? { lead: `${done} of ${fridge.length} shelves.`, rest: `Next: ${next}.`, small: '' }
      : { lead: 'Now the fridge.', rest: `Start with ${next}.`, small: '' };
  }
  const make = things(v, 'fridge').find((t) => t.get !== null);
  const small = make ? `Make ${qtyWords(make.get!, make.unit)} ${lower(make.name)} tonight.` : '';
  const first = fridge.flatMap((s) => s.tubs).find((u) => u.word === 'use first');
  if (first) {
    const name = things(v, 'fridge').find((t) => t.id === first.thing)!.name;
    return {
      lead: `Use the ${TAPES[first.tape]} ${lower(name)} first.`,
      rest: `It was made on ${WEEKDAYS[first.tape]}.`,
      small,
    };
  }
  return { lead: 'The fridge is good.', rest: '', small };
}

// The Store row on Today
export function todayWords(v: StoreView): string {
  if (!v.setup.store) return 'Fill the store';
  const u = urgent(v);
  if (u.length) return `${u[0].name} ${runs(u[0].name)} out ${u[0].daysLeft === 0 ? 'today' : u[0].runsOut}`;
  return 'All good';
}

export const shelfName = (id: string) => SHELVES.find((s) => s.id === id)?.name ?? id;
