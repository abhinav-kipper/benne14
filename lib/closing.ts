// The nightly closing checklist (owner app → Today → Closing, docs/closing.md): the same lines every
// night, ticked off on the family's phones, two lines the app ticks by itself, and the two
// notifications around closing time. Pure, so the server, the page and the tests share it.
// tests/unit/closing.test.ts.
import { addDays, istDay, istHour } from './orders';
import { closeOn } from './shop';

export const GROUPS = ['kitchen', 'shop'] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_NAME: Record<Group, string> = { kitchen: 'Kitchen', shop: 'Shop' };
export const MAX_NAME = 60;
export const MAX_BY = 24;
export const MAX_LINES = 40; // the owner's own lines; a list longer than this is no longer a checklist

// A line a person ticks. The usual ones come with the app; the owner's own have ids "c-…". A stored
// row with a usual line's id is the owner's change to it (renamed, moved, taken off the list).
export interface Line {
  id: string;
  name: string;
  grp: Group;
  pos: number; // order within its group
  hidden?: boolean; // taken off the list; put back from "Deleted lines"
  custom?: boolean;
}
const usual = (grp: Group, names: [string, string][]): Line[] =>
  names.map(([id, name], pos) => ({ id, name, grp, pos }));
export const DEFAULT_LINES: Line[] = [
  ...usual('kitchen', [
    ['gas', 'Gas off at the cylinder'],
    ['fridges', 'Fridges on, doors shut'],
    ['food', 'Food covered and put away'],
    ['soak', 'Rice and dal soaked for tomorrow'],
    ['tawa', 'Tawa and counters cleaned'],
  ]),
  ...usual('shop', [
    ['bins', 'Dustbins emptied and inside'],
    ['screens', 'Kiosk and TV off'],
    ['water', 'Taps and water motor off'],
    ['lights', 'Lights, fans and signboard off'],
    ['shutter', 'Shutter down, all locks done'],
  ]),
];
export const isBaseLine = (id: string) => DEFAULT_LINES.some((l) => l.id === id);
export const isLineId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{2,24}$/.test(v);

// Every line, the usual ones as the owner changed them, in order: by group, then position (a usual
// line before the owner's own at the same position). `all`: with those taken off the list too.
export function allLines(stored: Line[], all = false): Line[] {
  const own = new Map(stored.map((l) => [l.id, l]));
  const base = DEFAULT_LINES.map((d) => (own.has(d.id) ? { ...d, ...pick(own.get(d.id)!) } : d));
  const mine = stored.filter((l) => !isBaseLine(l.id)).map((l) => ({ ...pick(l), custom: true }));
  const out = [...base, ...mine].sort(
    (a, b) =>
      GROUPS.indexOf(a.grp) - GROUPS.indexOf(b.grp) ||
      a.pos - b.pos ||
      Number(!!a.custom) - Number(!!b.custom) ||
      a.id.localeCompare(b.id),
  );
  return all ? out : out.filter((l) => !l.hidden);
}
const pick = (l: Line): Line => ({
  id: l.id,
  name: l.name,
  grp: l.grp,
  pos: l.pos,
  ...(l.hidden ? { hidden: true } : {}),
});

// ---- tonight ------------------------------------------------------------------------------------

export interface Tick {
  lineId: string;
  by: string;
  at: string;
}
// What the app knows about the night without anyone ticking: orders still in the kitchen, and
// whether today's costs are in.
export interface Facts {
  open: number; // orders placed that day still new, cooking or ready
  lastHandedAt: string | null; // when the last of them left the kitchen
  spent: number; // rupees of purchases entered for the day
  purchases: number; // how many purchases (trips)
  quiet: boolean; // the day is marked "nothing bought"
  lastSpendAt: string | null;
}
export const AUTO_ORDERS = 'auto-orders';
export const AUTO_COSTS = 'auto-costs';
export interface NightLine {
  id: string;
  name: string;
  grp: Group | 'auto';
  done: boolean;
  by: string | null; // who ticked it (a person's line)
  at: string | null;
  note: string | null; // the line under an automatic one
  custom?: boolean;
}
export interface Night {
  day: string;
  closesAt: number; // closing hour, 24 h IST
  lines: NightLine[]; // the app's two, then Kitchen, then Shop
  done: number;
  total: number;
  finishedAt: string | null; // when the last line was done, once every line is
}

const inr = (n: number) => '₹' + n.toLocaleString('en-IN');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function night(day: string, lines: Line[], ticks: Tick[], f: Facts): Night {
  const by = new Map(ticks.map((t) => [t.lineId, t]));
  const ordersDone = f.open === 0;
  const costsDone = f.purchases > 0 || f.quiet;
  const out: NightLine[] = [
    {
      id: AUTO_ORDERS,
      name: 'Every order handed over',
      grp: 'auto',
      done: ordersDone,
      by: null,
      at: ordersDone ? f.lastHandedAt : null,
      note: ordersDone ? 'Nothing left in the kitchen' : `${f.open} still in the kitchen`,
    },
    {
      id: AUTO_COSTS,
      name: "Today's costs added",
      grp: 'auto',
      done: costsDone,
      by: null,
      at: costsDone ? f.lastSpendAt : null,
      note:
        f.purchases > 0
          ? `${inr(f.spent)} in ${plural(f.purchases, 'purchase', 'purchases')}`
          : f.quiet
            ? 'Nothing bought today'
            : 'Nothing added for today yet',
    },
    ...lines.map((l) => {
      const t = by.get(l.id);
      return {
        id: l.id,
        name: l.name,
        grp: l.grp,
        done: !!t,
        by: t?.by ?? null,
        at: t?.at ?? null,
        note: null,
        ...(l.custom ? { custom: true } : {}),
      };
    }),
  ];
  return counted({ day, closesAt: closeOn(day), lines: out, done: 0, total: 0, finishedAt: null });
}
// The night's figures worked out again from its lines (also after a change the phone makes itself).
export function counted(n: Night): Night {
  const done = n.lines.filter((l) => l.done).length;
  const ats = n.lines.map((l) => l.at).filter((a): a is string => !!a);
  return {
    ...n,
    done,
    total: n.lines.length,
    finishedAt: done === n.lines.length && ats.length ? ats.reduce((a, b) => (a > b ? a : b)) : null,
  };
}

// The Closing row on Today: "Not started", "7 of 12", "Done 10:52 pm" (or just "Done").
export function closingWords(n: Night): string {
  if (n.total > 0 && n.done === n.total) return n.finishedAt ? `Done ${clock(n.finishedAt)}` : 'Done';
  return n.lines.some((l) => l.grp !== 'auto' && l.done) ? `${n.done} of ${n.total}` : 'Not started';
}

// What the owner app is given (GET /api/admin/closing, and the answer to every change).
export interface ClosingView {
  ready: boolean; // false until database update 0027_closing is run
  night: Night;
  deleted: Line[]; // taken off the list, to put back
  names: string[]; // who has ticked or bought lately: the buttons of "Who is ticking?"
}

// The night a moment belongs to: the IST day, except in the small hours, which still belong to the
// night before until 6 am (a tick at 00:10 on a Tuesday is Monday night's). The route and the page
// both go by this, so a page left open past midnight keeps showing the same night until 6 am.
export const MORNING_HOUR = 6;
export function nightOf(nowMs: number): string {
  const today = istDay(new Date(nowMs));
  return istHour(new Date(nowMs).toISOString()) < MORNING_HOUR ? addDays(today, -1) : today;
}
// How long after closing a notification may still go (closingPush), and the whole window it may go
// in: from BEFORE_MIN before closing to LATE_HOURS after. Outside it the watch reads nothing.
export const LATE_HOURS = 2;
export const inSendWindow = (nowMs: number, day = nightOf(nowMs)) => {
  const close = closingMs(day);
  return nowMs >= close - BEFORE_MIN * 60_000 && nowMs < close + LATE_HOURS * 3600_000;
};
// The moment a day's closing time comes, in ms.
export const closingMs = (day: string) => Date.parse(`${day}T${String(closeOn(day)).padStart(2, '0')}:00:00+05:30`);

// ---- the two notifications ----------------------------------------------------------------------

export const SENT_KINDS = ['start', 'late'] as const;
export type SentKind = (typeof SENT_KINDS)[number];
export const BEFORE_MIN = 15; // the first one, before closing
export const LATE_MIN = 30; // "not finished", after closing
export const BODY_MAX = 120;

export interface Push {
  kind: SentKind;
  title: string;
  body: string;
}
// What to send now, if anything. Nothing on a day with no orders (the shop was shut), once the list
// is complete, or outside closing − 15 min to closing + 2 h (a late call next morning sends nothing).
// Each kind goes once a night: `sent` is what the database says has gone.
export function closingPush(nowMs: number, n: Night, sent: SentKind[], hadOrders: boolean): Push | null {
  if (!hadOrders || n.done === n.total) return null;
  if (!inSendWindow(nowMs, n.day)) return null;
  const close = closingMs(n.day);
  if (nowMs >= close + LATE_MIN * 60_000) {
    if (sent.includes('late')) return null;
    const left = n.lines.filter((l) => !l.done);
    return { kind: 'late', title: `Closing not finished: ${left.length} left`, body: listOf(left.map((l) => l.name)) };
  }
  if (sent.includes('start')) return null;
  return {
    kind: 'start',
    title: `Closing time: ${n.total} things before you lock up`,
    body: "Gas, fridges, locks and today's costs. Tap to tick them off.",
  };
}
// "Gas off at the cylinder. Kiosk and TV off", cut to about BODY_MAX letters with "and 3 more".
export function listOf(names: string[], max = BODY_MAX): string {
  const all = names.join('. ');
  if (all.length <= max) return all;
  for (let k = names.length - 1; k >= 1; k--) {
    const s = `${names.slice(0, k).join('. ')} and ${names.length - k} more`;
    if (s.length <= max) return s;
  }
  return `${names.length} lines`;
}

// ---- input from the owner app -------------------------------------------------------------------

const text = (v: unknown) =>
  typeof v === 'string'
    ? v
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
// Who ticked: a first name, up to 24 letters.
export function cleanBy(v: unknown): string | null {
  const s = text(v);
  return s && s.length <= MAX_BY ? s : null;
}
// { id?, name, grp } → a line. `existing`: every line, those taken off the list too; `pos` the place
// a new line takes (the end of its group).
export function cleanLine(b: unknown, id: string, existing: Line[]): Line | { error: string } {
  const l = (b ?? {}) as Record<string, unknown>;
  const name = text(l.name);
  if (!name || name.length > MAX_NAME) return { error: `Write the line, up to ${MAX_NAME} letters` };
  if (!GROUPS.includes(l.grp as Group)) return { error: 'Pick Kitchen or Shop' };
  const same = existing.find((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase());
  if (same)
    return {
      error: same.hidden ? 'That was deleted. Put it back from Deleted lines.' : 'That is already on the list.',
    };
  const was = existing.find((x) => x.id === id);
  const grp = l.grp as Group;
  const pos =
    was && was.grp === grp ? was.pos : Math.max(-1, ...existing.filter((x) => x.grp === grp).map((x) => x.pos)) + 1;
  return { id, name, grp, pos, ...(was?.hidden ? { hidden: true } : {}) };
}
// { order: [{ grp, ids }] } → every line moved, with its new group and position. Each id once, and
// only lines that exist.
export function cleanOrder(b: unknown, existing: Line[]): Line[] | { error: string } {
  if (!Array.isArray(b) || b.length === 0 || b.length > GROUPS.length) return { error: 'Bad order' };
  const byId = new Map(existing.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const out: Line[] = [];
  for (const g of b as unknown[]) {
    const o = (g ?? {}) as Record<string, unknown>;
    if (!GROUPS.includes(o.grp as Group) || !Array.isArray(o.ids) || o.ids.length > 100) return { error: 'Bad order' };
    for (const [pos, id] of (o.ids as unknown[]).entries()) {
      if (typeof id !== 'string' || seen.has(id) || !byId.has(id)) return { error: 'Bad order' };
      seen.add(id);
      out.push({ ...byId.get(id)!, grp: o.grp as Group, pos });
    }
  }
  return out;
}

// The time a line was ticked, as a phone says it: "10:52 pm".
export const clock = (iso: string) =>
  new Date(iso)
    .toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
    .toLowerCase()
    .replace(/\s+/g, ' ');
