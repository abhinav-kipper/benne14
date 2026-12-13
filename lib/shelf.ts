// The store and the fridge (owner app → Today → Store; docs/store.md): what is on each shelf, how
// much is there, how fast it goes, what to buy and what to make. Everything here is worked out from
// three lists the server keeps: the things (the usual ones are below; the table holds the owner's
// additions and changes), the moves (counts, buys, what was made or thrown away) and the fridge's
// tubs. Amounts are whole numbers in the smallest unit: pieces, grams, millilitres.
import { nightOf } from './closing';
import { addDays } from './orders';
import { fridgeSay, storeSay, todayWords } from './shelf-words';
export { dateWords, entryWords, qtyWords, todayWords } from './shelf-words';
export { allThings, cleanOrder, cleanThing, DEFAULT_STEP, DEFAULT_THINGS } from './shelf-things';

export type Unit = 'pc' | 'g' | 'ml';
export type Area = 'store' | 'fridge';
export type ShelfId = 'packaging' | 'cutlery' | 'kitchen' | 'dry' | 'spices' | 'batter' | 'chutney' | 'tea';
export const SHELVES: { id: ShelfId; name: string; area: Area }[] = [
  { id: 'packaging', name: 'Packaging', area: 'store' },
  { id: 'cutlery', name: 'Cutlery and bags', area: 'store' },
  { id: 'kitchen', name: 'Kitchen', area: 'store' },
  { id: 'dry', name: 'Dry store', area: 'store' },
  { id: 'spices', name: 'Spices', area: 'store' },
  { id: 'batter', name: 'Batter', area: 'fridge' },
  { id: 'chutney', name: 'Chutney and sambar', area: 'fridge' },
  { id: 'tea', name: 'Coffee and tea', area: 'fridge' },
];
export const UNITS: Unit[] = ['pc', 'g', 'ml'];
// The drawings (app/admin/screens/StoreArt.tsx)
export const PICS = [
  'stack',
  'bowls',
  'tubs',
  'cups',
  'tin',
  'jerry',
  'bucket',
  'sack',
  'jar',
  'plates',
  'cutlery',
  'bags',
  'podi',
] as const;

export interface Thing {
  id: string;
  shelf: ShelfId;
  name: string;
  pic: string;
  unit: Unit;
  step: number; // one mark on the dial, in the thing's unit
  pos: number; // place on its shelf
  hidden?: boolean; // taken off the store
  custom?: boolean; // the owner's own, not one of the usual things
}
export interface Move {
  key: string;
  thing: string;
  kind: 'count' | 'bought' | 'made' | 'threw';
  qty: number;
  paid: number | null; // rupees, for a buy, when known
  why: 'spoiled' | 'broken' | 'spilled' | null; // for a throw-away
  by: string | null;
  at: string;
}
export interface Tub {
  id: string;
  thing: string;
  day: string; // the night it was made (YYYY-MM-DD): its tape colour
  qty: number;
  pos: number;
  gone: string | null; // when it was emptied
  by: string | null;
  at: string;
}
export type Marks = Record<string, string>; // 'done:<shelf>' → when its setup was finished
export interface Recent {
  key: string;
  kind: Move['kind'];
  qty: number;
  paid: number | null;
  why: Move['why'];
  by: string | null;
  at: string;
}
export interface ThingView {
  id: string;
  name: string;
  pic: string;
  unit: Unit;
  step: number;
  n: number | null; // on hand now; null until it is counted
  perDay: number | null;
  daysLeft: number | null;
  runsOut: string | null; // a weekday, within two weeks
  guess: boolean; // its last count is old
  get: number | null; // to buy, or to make
  price: number | null; // rupees, at the last price paid
  lastCount: string | null;
  recent: Recent[]; // newest first
}
export interface TubView {
  id: string;
  thing: string;
  day: string;
  qty: number;
  word: string;
  tape: number; // 0 Monday … 6 Sunday
}
export interface ShelfView {
  id: ShelfId;
  name: string;
  area: Area;
  done: boolean;
  things: ThingView[];
  tubs: TubView[];
}
export interface Say {
  lead: string;
  rest: string;
  small: string;
}
export interface StoreView {
  ready: boolean;
  now: string;
  night: string;
  shelves: ShelfView[];
  setup: { store: boolean; fridge: boolean; next: ShelfId | null };
  say: { store: Say; fridge: Say };
  toBuy: string[];
  toMake: string[];
  weekly: string[];
  nightDone: boolean;
  today: string;
}

export const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const MAX_QTY = 1_000_000;
export const MAX_PAID = 1_000_000;
export const MAX_STEP = 100_000;
export const MAX_OWN = 80;
export const MAX_TUBS = 60;
export const MAX_NAME = 30;
export const isThingId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{2,32}$/.test(v);
export const shelfOf = (id: unknown) => SHELVES.find((s) => s.id === id);
export const areaOf = (shelf: ShelfId) => shelfOf(shelf)!.area;

const DAY = 86_400_000;
const ms = (iso: string) => Date.parse(iso);
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const TAPES = ['red', 'orange', 'yellow', 'green', 'purple', 'grey', 'blue'];
export const weekdayOf = (day: string) => (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 Monday
const istDayOf = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);
export const WEEK_DAYS = 7;
export const GUESS_DAYS = 21;
export const BUY_FOR = 14; // a to-buy amount lasts this many days
export const MAKE_FOR = 2;
export const LOW_DAYS = 5; // on the to-buy list from here
export const URGENT_DAYS = 2; // Benne says it, and (release 2) the night warning

interface Figures {
  n: number | null;
  perDay: number | null;
  lastCount: string | null;
  pack: number | null; // the last amount bought or made
  unitPaid: { paid: number; qty: number } | null;
}
function figures(mine: Move[], nowMs: number): Figures {
  const counts = mine.filter((m) => m.kind === 'count');
  const inflow = (m: Move) => m.kind === 'bought' || m.kind === 'made';
  const between = (a: number, b: number, f: (m: Move) => boolean) =>
    mine.filter((m) => f(m) && ms(m.at) > a && ms(m.at) <= b).reduce((s, m) => s + m.qty, 0);
  const pairs: { used: number; days: number }[] = [];
  for (let i = 1; i < counts.length; i++) {
    const a = counts[i - 1];
    const b = counts[i];
    const days = (ms(b.at) - ms(a.at)) / DAY;
    if (days < 0.5) continue;
    const used =
      a.qty + between(ms(a.at), ms(b.at), inflow) - between(ms(a.at), ms(b.at), (m) => m.kind === 'threw') - b.qty;
    if (used < 0) continue;
    pairs.push({ used, days });
  }
  const last4 = pairs.slice(-4);
  const days = last4.reduce((s, p) => s + p.days, 0);
  const perDay = last4.length && days > 0 ? last4.reduce((s, p) => s + p.used, 0) / days : null;
  const last = counts.at(-1) ?? null;
  let n: number | null = null;
  if (last) {
    const t = ms(last.at);
    const since = (nowMs - t) / DAY;
    n =
      last.qty +
      between(t, Infinity, inflow) -
      between(t, Infinity, (m) => m.kind === 'threw') -
      (perDay ? Math.round(perDay * Math.max(0, since)) : 0);
    n = Math.max(0, n);
  }
  const packs = mine.filter(inflow);
  const paid = [...packs].reverse().find((m) => m.paid !== null && m.qty > 0);
  return {
    n,
    perDay,
    lastCount: last?.at ?? null,
    pack: packs.at(-1)?.qty || null,
    unitPaid: paid ? { paid: paid.paid!, qty: paid.qty } : null,
  };
}

// up to the last pack bought or made, or to a whole mark of the thing's dial when there is none yet
const roundUp = (need: number, pack: number | null, step: number) =>
  pack ? Math.max(1, Math.ceil(need / pack)) * pack : Math.max(1, Math.ceil(need / step)) * step;

function thingView(t: Thing, mine: Move[], tubs: TubView[] | null, nowMs: number): ThingView {
  const f = figures(mine, nowMs);
  const fridge = areaOf(t.shelf) === 'fridge';
  const n = tubs ? tubs.filter((u) => u.thing === t.id).reduce((s, u) => s + u.qty, 0) : f.n;
  const daysLeft = n !== null && f.perDay && f.perDay > 0 ? Math.floor(n / f.perDay) : null;
  const guess = !fridge && !!f.lastCount && nowMs - ms(f.lastCount) > GUESS_DAYS * DAY;
  let get: number | null = null;
  if (n !== null && !fridge && ((daysLeft !== null && daysLeft <= LOW_DAYS) || guess)) {
    if (f.perDay) {
      const need = Math.ceil(f.perDay * BUY_FOR - n);
      if (need > 0) get = roundUp(need, f.pack, t.step);
      else if (guess) get = f.pack;
    } else get = f.pack;
  }
  if (n !== null && fridge && (n === 0 || (daysLeft !== null && daysLeft <= 1))) {
    const need = f.perDay ? Math.ceil(f.perDay * MAKE_FOR - n) : 0;
    get = need > 0 ? roundUp(need, f.pack, t.step) : n === 0 ? f.pack : null;
  }
  return {
    id: t.id,
    name: t.name,
    pic: t.pic,
    unit: t.unit,
    step: t.step,
    n,
    perDay: f.perDay,
    daysLeft,
    runsOut: daysLeft !== null && daysLeft <= 13 ? WEEKDAYS[weekdayOf(istDayOf(nowMs + daysLeft * DAY))] : null,
    guess,
    get,
    price: get && f.unitPaid ? Math.round((get * f.unitPaid.paid) / f.unitPaid.qty) : null,
    lastCount: f.lastCount,
    recent: [...mine]
      .reverse()
      .slice(0, 5)
      .map((m) => ({ key: m.key, kind: m.kind, qty: m.qty, paid: m.paid, why: m.why, by: m.by, at: m.at })),
  };
}

function tubViews(things: Thing[], tubs: Tub[], night: string): TubView[] {
  const live = tubs
    .filter((u) => !u.gone)
    .sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const order = (id: string) => things.findIndex((t) => t.id === id);
  return live
    .filter((u) => order(u.thing) >= 0)
    .sort((a, b) => order(a.thing) - order(b.thing))
    .map((u) => {
      const mine = live.filter((x) => x.thing === u.thing);
      const age = Math.round((Date.parse(night + 'T00:00:00Z') - Date.parse(u.day + 'T00:00:00Z')) / DAY);
      const word =
        mine.length > 1 && mine[0] === u
          ? 'use first'
          : age <= 0
            ? 'made today'
            : `${age} day${age === 1 ? '' : 's'} old`;
      return { id: u.id, thing: u.thing, day: u.day, qty: u.qty, word, tape: weekdayOf(u.day) };
    });
}

// Everything the Store and Fridge pages show.
export function storeView(
  things: Thing[],
  moves: Move[],
  tubs: Tub[],
  marks: Marks,
  nowMs: number,
  ready: boolean,
): StoreView {
  const night = nightOf(nowMs);
  const sorted = [...moves].sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
  const byThing = new Map<string, Move[]>();
  for (const m of sorted) byThing.set(m.thing, [...(byThing.get(m.thing) ?? []), m]);
  const allTubs = tubViews(things, tubs, night);
  const shelves: ShelfView[] = SHELVES.map((s) => {
    const done = !!marks[`done:${s.id}`];
    const mine = things.filter((t) => t.shelf === s.id);
    const ids = new Set(mine.map((t) => t.id));
    const tubsHere = s.area === 'fridge' ? allTubs.filter((u) => ids.has(u.thing)) : [];
    return {
      id: s.id,
      name: s.name,
      area: s.area,
      done,
      things: mine.map((t) =>
        thingView(
          t,
          byThing.get(t.id) ?? [],
          s.area === 'fridge' && (done || tubsHere.length) ? tubsHere : null,
          nowMs,
        ),
      ),
      tubs: tubsHere,
    };
  });
  const next = shelves.find((s) => !s.done)?.id ?? null;
  const store = shelves.filter((s) => s.area === 'store');
  const fridge = shelves.filter((s) => s.area === 'fridge');
  const every = (list: ShelfView[]) => list.flatMap((s) => s.things);
  const weekly = store
    .filter((s) => s.done)
    .flatMap((s) => s.things)
    .filter((t) => !t.lastCount || nowMs - ms(t.lastCount) >= WEEK_DAYS * DAY - 3600_000)
    .sort((a, b) => (b.perDay ?? -1) - (a.perDay ?? -1))
    .map((t) => t.id);
  const withTubs = new Set(allTubs.map((u) => u.thing));
  const nightDone = [...withTubs].every((id) =>
    (byThing.get(id) ?? []).some((m) => m.kind === 'count' && nightOf(ms(m.at)) === night),
  );
  const v: StoreView = {
    ready,
    now: new Date(nowMs).toISOString(),
    night,
    shelves,
    setup: { store: store.every((s) => s.done), fridge: fridge.every((s) => s.done), next },
    say: { store: { lead: '', rest: '', small: '' }, fridge: { lead: '', rest: '', small: '' } },
    toBuy: every(store)
      .filter((t) => t.get !== null)
      .map((t) => t.id),
    toMake: every(fridge)
      .filter((t) => t.get !== null)
      .map((t) => t.id),
    weekly,
    nightDone,
    today: '',
  };
  v.say = { store: storeSay(v), fridge: fridgeSay(v) };
  v.today = todayWords(v);
  return v;
}

// The night a tub may say it was made on: from 30 days back to tonight.
export const tubDayOk = (day: string, nowMs: number) => {
  const night = nightOf(nowMs);
  return day <= night && day >= addDays(night, -30);
};
