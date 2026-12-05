import { describe, expect, it } from 'vitest';
import {
  allLines,
  AUTO_COSTS,
  AUTO_ORDERS,
  cleanBy,
  cleanLine,
  cleanOrder,
  clock,
  closingPush,
  closingWords,
  counted,
  inSendWindow,
  DEFAULT_LINES,
  listOf,
  night,
  nightOf,
  type Facts,
  type Line,
} from '@/lib/closing';
import { orderAfter } from '@/app/admin/screens/closingLift';
import { closeOn } from '@/lib/shop';

const FRI = '2026-12-04';
const SAT = '2026-12-05';
const ist = (day: string, hm: string) => Date.parse(`${day}T${hm}:00+05:30`);
const quietDay: Facts = {
  open: 0,
  lastHandedAt: '2026-12-04T16:20:00.000Z',
  spent: 0,
  purchases: 0,
  quiet: false,
  lastSpendAt: null,
};

describe('closing hours', () => {
  it('closes at 10 pm Monday to Friday and 11 pm on Saturday and Sunday', () => {
    expect(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', FRI].map(closeOn)).toEqual([22, 22, 22, 22, 22]);
    expect([SAT, '2026-12-06'].map(closeOn)).toEqual([23, 23]);
  });

  it('keeps the small hours with the night before, until 6 am', () => {
    const MON = '2026-11-30',
      TUE = '2026-12-01';
    expect(nightOf(ist(MON, '23:59'))).toBe(MON);
    expect(nightOf(ist(TUE, '00:10'))).toBe(MON); // a weekday: not Tuesday's list with Monday's ticks
    expect(nightOf(ist(TUE, '05:59'))).toBe(MON);
    expect(nightOf(ist(TUE, '06:00'))).toBe(TUE);
    expect(nightOf(ist('2026-12-06', '00:30'))).toBe(SAT);
    expect(nightOf(ist(SAT, '14:00'))).toBe(SAT);
  });

  it('may send only from 15 minutes before closing to two hours after', () => {
    expect(inSendWindow(ist(FRI, '21:44'))).toBe(false);
    expect(inSendWindow(ist(FRI, '21:45'))).toBe(true);
    expect(inSendWindow(ist(FRI, '23:59'))).toBe(true);
    expect(inSendWindow(ist(SAT, '00:00'))).toBe(false); // Friday's night, but past 10 pm + 2 h
    expect(inSendWindow(ist('2026-12-06', '00:59'))).toBe(true); // Saturday closes at 11 pm
    expect(inSendWindow(ist('2026-12-06', '01:00'))).toBe(false);
    expect(inSendWindow(ist(FRI, '14:00'))).toBe(false);
  });
});

describe('the list', () => {
  it('starts with the five kitchen lines and the five shop lines', () => {
    const l = allLines([]);
    expect(l.map((x) => x.name)).toEqual(DEFAULT_LINES.map((x) => x.name));
    expect(l.filter((x) => x.grp === 'kitchen')).toHaveLength(5);
    expect(l[0].name).toBe('Gas off at the cylinder');
    expect(l.at(-1)!.name).toBe('Shutter down, all locks done');
  });

  it('lays the owner’s changes over it: renamed, moved, taken off, and their own lines', () => {
    const stored: Line[] = [
      { id: 'gas', name: 'Gas off (cylinder)', grp: 'kitchen', pos: 0 },
      { id: 'tawa', name: 'Tawa and counters cleaned', grp: 'shop', pos: 0 }, // moved to the top of Shop
      { id: 'bins', name: 'Dustbins emptied and inside', grp: 'shop', pos: 0, hidden: true },
      { id: 'c-chimney1', name: 'Chimney off', grp: 'kitchen', pos: 5 },
    ];
    const l = allLines(stored);
    expect(l.filter((x) => x.grp === 'kitchen').map((x) => x.id)).toEqual([
      'gas',
      'fridges',
      'food',
      'soak',
      'c-chimney1',
    ]);
    expect(l.find((x) => x.id === 'gas')!.name).toBe('Gas off (cylinder)');
    expect(l.filter((x) => x.grp === 'shop')[0].id).toBe('tawa');
    expect(l.some((x) => x.id === 'bins')).toBe(false);
    expect(allLines(stored, true).find((x) => x.id === 'bins')).toMatchObject({ hidden: true });
    expect(l.find((x) => x.id === 'c-chimney1')).toMatchObject({ custom: true });
  });
});

describe('tonight', () => {
  it('counts the app’s two lines and every ticked line, and says who ticked', () => {
    const n = night(SAT, allLines([]), [{ lineId: 'gas', by: 'Papa', at: '2026-12-05T17:22:00.000Z' }], quietDay);
    expect(n.total).toBe(12);
    expect(n.done).toBe(2); // every order handed over, and the gas
    expect(n.closesAt).toBe(23);
    expect(n.lines.slice(0, 2).map((l) => l.id)).toEqual([AUTO_ORDERS, AUTO_COSTS]);
    expect(n.lines.find((l) => l.id === 'gas')).toMatchObject({ done: true, by: 'Papa' });
    expect(clock(n.lines.find((l) => l.id === 'gas')!.at!)).toBe('10:52 pm');
    expect(n.finishedAt).toBeNull();
  });

  it('ticks "every order handed over" only when nothing is left in the kitchen', () => {
    const busy = night(SAT, [], [], { ...quietDay, open: 3 });
    expect(busy.lines[0]).toMatchObject({ done: false, note: '3 still in the kitchen' });
    expect(night(SAT, [], [], quietDay).lines[0]).toMatchObject({ done: true, note: 'Nothing left in the kitchen' });
  });

  it('ticks "today’s costs added" for a purchase or a day marked nothing bought', () => {
    expect(night(SAT, [], [], quietDay).lines[1]).toMatchObject({
      done: false,
      note: 'Nothing added for today yet',
    });
    expect(night(SAT, [], [], { ...quietDay, spent: 1410, purchases: 2 }).lines[1]).toMatchObject({
      done: true,
      note: '₹1,410 in 2 purchases',
    });
    expect(night(SAT, [], [], { ...quietDay, spent: 300, purchases: 1 }).lines[1].note).toBe('₹300 in 1 purchase');
    expect(night(SAT, [], [], { ...quietDay, quiet: true }).lines[1]).toMatchObject({
      done: true,
      note: 'Nothing bought today',
    });
  });

  it('says when it was finished once every line is done', () => {
    const lines = allLines([]).slice(0, 2);
    const ticks = [
      { lineId: 'gas', by: 'Papa', at: '2026-12-05T17:22:00.000Z' },
      { lineId: 'fridges', by: 'Aditya', at: '2026-12-05T17:38:00.000Z' },
    ];
    const n = night(SAT, lines, ticks, { ...quietDay, quiet: true });
    expect(n.done).toBe(n.total);
    expect(clock(n.finishedAt!)).toBe('11:08 pm');
  });
});

describe('the closing notifications', () => {
  const open = (day: string) => night(day, allLines([]), [], quietDay);
  const at = (day: string, hm: string, sent: ('start' | 'late')[] = [], n = open(day), hadOrders = true) =>
    closingPush(ist(day, hm), n, sent, hadOrders);

  it('on a weekday: the first from 9:45 pm, "not finished" from 10:30 pm', () => {
    expect(at(FRI, '21:44')).toBeNull();
    expect(at(FRI, '21:45')).toMatchObject({ kind: 'start', title: 'Closing time: 12 things before you lock up' });
    expect(at(FRI, '21:45')!.body).toBe("Gas, fridges, locks and today's costs. Tap to tick them off.");
    expect(at(FRI, '22:29', ['start'])).toBeNull();
    expect(at(FRI, '22:31', ['start'])).toMatchObject({ kind: 'late', title: 'Closing not finished: 11 left' });
  });

  it('on a weekend: the first from 10:45 pm, "not finished" from 11:30 pm', () => {
    expect(at(SAT, '22:44')).toBeNull();
    expect(at(SAT, '22:45')).toMatchObject({ kind: 'start' });
    expect(at(SAT, '23:29', ['start'])).toBeNull();
    expect(at(SAT, '23:31', ['start'])).toMatchObject({ kind: 'late' });
    // the half-hour after a Saturday's closing falls on Sunday's date: still Saturday's night
    expect(nightOf(ist('2026-12-06', '00:15'))).toBe(SAT);
    expect(closingPush(ist('2026-12-06', '00:15'), open(SAT), ['start'], true)).toMatchObject({ kind: 'late' });
  });

  it('sends each once, nothing two hours after closing, and nothing before the window', () => {
    expect(at(FRI, '21:50', ['start'])).toBeNull();
    expect(at(FRI, '22:40', ['start', 'late'])).toBeNull();
    expect(closingPush(ist(SAT, '00:01'), open(FRI), [], true)).toBeNull(); // Friday's +2 h is midnight
    expect(at(FRI, '13:00')).toBeNull();
    // the server's first call after closing came late: only "not finished" goes
    expect(at(FRI, '22:35')).toMatchObject({ kind: 'late' });
  });

  it('sends nothing on a day with no orders, or once the list is complete', () => {
    expect(at(FRI, '21:50', [], open(FRI), false)).toBeNull();
    const all = allLines([]);
    const done = night(
      FRI,
      all,
      all.map((l) => ({ lineId: l.id, by: 'Papa', at: '2026-12-04T16:30:00.000Z' })),
      { ...quietDay, quiet: true },
    );
    expect(done.done).toBe(done.total);
    expect(at(FRI, '21:50', [], done)).toBeNull();
    expect(at(FRI, '22:40', ['start'], done)).toBeNull();
  });

  it('names the open lines, cut to about 120 letters', () => {
    const all = allLines([]);
    const ticked = all.slice(0, 8).map((l) => ({ lineId: l.id, by: 'Papa', at: '2026-12-04T16:30:00.000Z' }));
    const n = night(FRI, all, ticked, { ...quietDay, quiet: true });
    expect(at(FRI, '22:31', ['start'], n)).toEqual({
      kind: 'late',
      title: 'Closing not finished: 2 left',
      body: 'Lights, fans and signboard off. Shutter down, all locks done',
    });
    const long = listOf(all.map((l) => l.name));
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long).toMatch(/^Gas off at the cylinder\. .* and \d+ more$/);
  });
});

describe('input from the owner app', () => {
  const lines = allLines([], true);
  it('takes a new line up to 60 letters into a group, at its end', () => {
    expect(cleanLine({ name: '  Chimney   off ', grp: 'kitchen' }, 'c-abc12345', lines)).toEqual({
      id: 'c-abc12345',
      name: 'Chimney off',
      grp: 'kitchen',
      pos: 5,
    });
    expect(cleanLine({ name: 'x'.repeat(61), grp: 'kitchen' }, 'c-abc12345', lines)).toHaveProperty('error');
    expect(cleanLine({ name: '', grp: 'kitchen' }, 'c-abc12345', lines)).toHaveProperty('error');
    expect(cleanLine({ name: 'Chimney', grp: 'roof' }, 'c-abc12345', lines)).toHaveProperty('error');
  });

  it('refuses a name already on the list, whatever its case', () => {
    expect(cleanLine({ name: 'gas off at the CYLINDER', grp: 'shop' }, 'c-abc12345', lines)).toEqual({
      error: 'That is already on the list.',
    });
    // renaming a line to its own name is fine
    expect(cleanLine({ name: 'Gas off at the cylinder', grp: 'kitchen' }, 'gas', lines)).toMatchObject({ pos: 0 });
  });

  it('takes a new order only of lines that exist, each once', () => {
    const r = cleanOrder(
      [
        { grp: 'kitchen', ids: ['fridges', 'gas'] },
        { grp: 'shop', ids: ['food'] },
      ],
      lines,
    );
    expect(r).toEqual([
      { id: 'fridges', name: 'Fridges on, doors shut', grp: 'kitchen', pos: 0 },
      { id: 'gas', name: 'Gas off at the cylinder', grp: 'kitchen', pos: 1 },
      { id: 'food', name: 'Food covered and put away', grp: 'shop', pos: 0 },
    ]);
    expect(cleanOrder([{ grp: 'kitchen', ids: ['gas', 'gas'] }], lines)).toHaveProperty('error');
    expect(cleanOrder([{ grp: 'kitchen', ids: ['nope'] }], lines)).toHaveProperty('error');
    expect(cleanOrder([{ grp: 'roof', ids: [] }], lines)).toHaveProperty('error');
    expect(cleanOrder('gas', lines)).toHaveProperty('error');
  });

  it('takes a name to tick with, up to 24 letters', () => {
    expect(cleanBy('  Papa ')).toBe('Papa');
    expect(cleanBy('')).toBeNull();
    expect(cleanBy('x'.repeat(25))).toBeNull();
    expect(cleanBy(5)).toBeNull();
  });
});

describe('the Today row', () => {
  const all = allLines([]);
  it('says Not started, then how many, then Done with the time', () => {
    expect(closingWords(night(FRI, all, [], quietDay))).toBe('Not started');
    const some = night(FRI, all, [{ lineId: 'gas', by: 'Papa', at: '2026-12-04T16:30:00.000Z' }], quietDay);
    expect(closingWords(some)).toBe('2 of 12');
    const ticks = all.map((l) => ({ lineId: l.id, by: 'Papa', at: '2026-12-04T16:52:00.000Z' }));
    expect(closingWords(night(FRI, all, ticks, { ...quietDay, quiet: true }))).toBe('Done 10:22 pm');
  });
  it('says Done even when no line carries a time', () => {
    const n = night(FRI, all, [], quietDay);
    const bare = counted({ ...n, lines: n.lines.map((l) => ({ ...l, done: true, at: null })) });
    expect(bare.finishedAt).toBeNull();
    expect(closingWords(bare)).toBe('Done');
  });
});

describe('dropping a lifted line', () => {
  const rows = [
    { id: 'a', grp: 'kitchen' as const },
    { id: 'b', grp: 'kitchen' as const },
  ];
  it('puts it into a group with no lines of its own', () => {
    expect(orderAfter(rows, 'b', { grp: 'shop', at: 0 }, ['kitchen', 'shop'])).toEqual([
      { grp: 'kitchen', ids: ['a'] },
      { grp: 'shop', ids: ['b'] },
    ]);
  });
  it('moves it within its group, and answers null when it lands where it was', () => {
    expect(orderAfter(rows, 'a', { grp: 'kitchen', at: 1 }, ['kitchen', 'shop'])).toEqual([
      { grp: 'kitchen', ids: ['b', 'a'] },
      { grp: 'shop', ids: [] },
    ]);
    expect(orderAfter(rows, 'a', { grp: 'kitchen', at: 0 }, ['kitchen', 'shop'])).toBeNull();
  });
});
