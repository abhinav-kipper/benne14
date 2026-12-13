import { describe, expect, it } from 'vitest';
import {
  allThings,
  cleanOrder,
  cleanThing,
  DEFAULT_THINGS,
  entryWords,
  qtyWords,
  storeView,
  type Marks,
  type Move,
  type Thing,
  type Tub,
} from '@/lib/shelf';

const ist = (day: string, hm = '22:00') => Date.parse(`${day}T${hm}:00+05:30`);
const iso = (day: string, hm = '22:00') => new Date(ist(day, hm)).toISOString();
const SUN = '2026-12-13';
let n = 0;
const mv = (thing: string, kind: Move['kind'], qty: number, day: string, extra: Partial<Move> = {}): Move => ({
  key: `k${String(++n).padStart(8, '0')}`,
  thing,
  kind,
  qty,
  paid: null,
  why: null,
  by: null,
  at: iso(day),
  ...extra,
});
const STORE_DONE: Marks = Object.fromEntries(
  ['packaging', 'cutlery', 'kitchen', 'dry', 'spices'].map((s) => [`done:${s}`, iso('2026-11-01')]),
);
const ALL_DONE: Marks = {
  ...STORE_DONE,
  'done:batter': iso('2026-11-01'),
  'done:chutney': iso('2026-11-01'),
  'done:tea': iso('2026-11-01'),
};
const view = (moves: Move[], at = ist(SUN), tubs: Tub[] = [], marks: Marks = ALL_DONE) =>
  storeView(allThings([]), moves, tubs, marks, at, true);
const thing = (v: ReturnType<typeof view>, id: string) => {
  for (const s of v.shelves) for (const t of s.things) if (t.id === id) return t;
  throw new Error(`no ${id}`);
};

describe('used a day and on hand', () => {
  it('works it out from two counts', () => {
    const t = thing(view([mv('bowls', 'count', 1000, '2026-12-07'), mv('bowls', 'count', 700, '2026-12-10')]), 'bowls');
    expect(t.perDay).toBe(100);
    expect(t.n).toBe(400); // 700 less three days at 100
    expect(t.daysLeft).toBe(4);
  });
  it('counts a buy between counts, weighted by days', () => {
    const t = thing(
      view([
        mv('bowls', 'count', 1000, '2026-12-01'),
        mv('bowls', 'count', 800, '2026-12-03'), // 100 a day over 2 days
        mv('bowls', 'bought', 500, '2026-12-04'),
        mv('bowls', 'count', 700, '2026-12-07'), // (800 + 500 − 700) = 600 over 4 days
      ]),
      'bowls',
    );
    expect(t.perDay).toBe(800 / 6);
  });
  it('leaves out a pair that comes out negative (a missed buy)', () => {
    const t = thing(
      view([
        mv('bowls', 'count', 300, '2026-12-01'),
        mv('bowls', 'count', 900, '2026-12-03'),
        mv('bowls', 'count', 600, '2026-12-06'),
      ]),
      'bowls',
    );
    expect(t.perDay).toBe(100);
  });
  it('leaves out two counts less than half a day apart', () => {
    const a = mv('bowls', 'count', 500, '2026-12-10');
    const b = { ...mv('bowls', 'count', 450, '2026-12-10'), at: iso('2026-12-10', '23:00') };
    expect(thing(view([a, b]), 'bowls').perDay).toBeNull();
  });
  it('takes buys and throw-aways since the last count, and never goes below 0', () => {
    const v = view([
      mv('bowls', 'count', 1000, '2026-12-07'),
      mv('bowls', 'count', 700, '2026-12-10'),
      mv('bowls', 'bought', 500, '2026-12-11'),
      mv('bowls', 'threw', 50, '2026-12-12'),
      mv('water-cups', 'count', 100, '2026-12-01'),
      mv('water-cups', 'count', 50, '2026-12-02'),
    ]);
    expect(thing(v, 'bowls').n).toBe(850);
    expect(thing(v, 'water-cups').n).toBe(0);
  });
  it('shows nothing for a thing never counted, and only the count after one', () => {
    const v = view([mv('water-cups', 'count', 120, '2026-12-12')]);
    expect(thing(v, 'bowls')).toMatchObject({ n: null, perDay: null, daysLeft: null, guess: false });
    expect(thing(v, 'water-cups')).toMatchObject({ n: 120, perDay: null, daysLeft: null });
  });
  it('calls a count older than 21 days a guess, and puts it on the to-buy list', () => {
    const v = view([mv('rice', 'count', 5000, '2026-11-20'), mv('rice', 'bought', 25000, '2026-11-20')]);
    expect(thing(v, 'rice').guess).toBe(true);
    expect(v.toBuy).toContain('rice');
  });
});

describe('days left, to buy, Benne', () => {
  const low = [
    mv('bowls', 'bought', 500, '2026-12-01'),
    mv('bowls', 'count', 800, '2026-12-08'),
    mv('bowls', 'count', 300, '2026-12-13'),
  ];
  it('says the weekday it runs out', () => {
    const t = thing(view(low, ist(SUN, '22:30')), 'bowls');
    expect(t.daysLeft).toBe(2);
    expect(t.runsOut).toBe('Tuesday');
  });
  it('rounds to buy up to the last pack', () => {
    // 100 a day: 14 days is 1400, less 300 on hand → 1100, in packs of 500 → 1500
    expect(thing(view(low, ist(SUN, '22:30')), 'bowls').get).toBe(1500);
    const one = [
      mv('ghee', 'bought', 500, '2026-12-01'),
      mv('ghee', 'count', 1000, '2026-12-06'),
      mv('ghee', 'count', 700, '2026-12-13'),
    ];
    // 300 g over 7 days, 14 days → 600, less 700 on hand → nothing needed: not on the list
    expect(thing(view(one, ist(SUN, '22:30')), 'ghee').get).toBeNull();
  });
  it('rounds to buy or make up to a whole step when nothing was bought or made yet', () => {
    // urad dal: 1000 g a day, 14 days is 14000, less 3700 on hand → 10300, in steps of 500 g → 10500
    const dal = [mv('urad-dal', 'count', 10_700, '2026-12-06'), mv('urad-dal', 'count', 3700, '2026-12-13')];
    expect(thing(view(dal, ist(SUN, '22:30')), 'urad-dal').get).toBe(10_500);
    // coconut chutney: 1500 g a day, 2 days is 3000, less 1200 in the fridge → 1800, in steps of 500 g → 2000
    const chutney = [
      mv('coconut-chutney', 'count', 2700, '2026-12-12'),
      mv('coconut-chutney', 'count', 1200, '2026-12-13'),
    ];
    const tubs: Tub[] = [
      { id: 'tubaaaaaaaa', thing: 'coconut-chutney', day: SUN, qty: 1200, pos: 0, gone: null, by: null, at: iso(SUN) },
    ];
    expect(thing(view(chutney, ist(SUN, '22:30'), tubs), 'coconut-chutney').get).toBe(2000);
  });
  it('has Benne say the most urgent thing', () => {
    const v = view(
      [...low, mv('water-cups', 'count', 400, '2026-12-08'), mv('water-cups', 'count', 300, '2026-12-13')],
      ist(SUN, '22:30'),
    );
    expect(v.say.store.lead).toBe('Bowls run out on Tuesday.');
    expect(v.say.store.rest).toBe('Buy 1500 today.');
  });
  it('says the store is counted while days left are not known yet', () => {
    expect(view([mv('bowls', 'count', 300, '2026-12-13')]).say.store.lead).toBe('The store is counted.');
  });
});

describe('words for amounts and entries', () => {
  it('writes amounts in kg and litres without decimals it does not need', () => {
    expect(qtyWords(1500, 'g')).toBe('1.5 kg');
    expect(qtyWords(2000, 'g')).toBe('2 kg');
    expect(qtyWords(600, 'g')).toBe('600 g');
    expect(qtyWords(8000, 'ml')).toBe('8 L');
    expect(qtyWords(500, 'ml')).toBe('500 ml');
    expect(qtyWords(130, 'pc')).toBe('130');
  });
  it('dates each entry, newest first, at most five', () => {
    const moves = [
      mv('bowls', 'bought', 500, '2026-12-11', { paid: 450 }),
      mv('bowls', 'count', 130, SUN, { by: 'Papa' }),
      ...[1, 2, 3, 4].map((d) => mv('bowls', 'count', 900, `2026-12-0${d}`)),
    ];
    const t = thing(view(moves), 'bowls');
    expect(t.recent).toHaveLength(5);
    expect(t.recent[0].qty).toBe(130);
    expect(entryWords(t.recent[0], 'pc')).toBe('Counted 130 · Sun 13 Dec · Papa');
    expect(entryWords(t.recent[1], 'pc')).toBe('Bought 500 · ₹450 · Fri 11 Dec');
  });
});

describe('the fridge', () => {
  const tub = (id: string, thing: string, day: string, qty: number, at = iso(day)): Tub => ({
    id,
    thing,
    day,
    qty,
    pos: 0,
    gone: null,
    by: null,
    at,
  });
  it('marks the oldest tub of a kind "use first" and today\'s "made today"', () => {
    const v = view([], ist(SUN, '22:30'), [
      tub('t-sat-00001', 'batter', '2026-12-12', 6000),
      tub('t-sun-00001', 'batter', SUN, 14000),
    ]);
    const tubs = v.shelves.find((s) => s.id === 'batter')!.tubs;
    expect(tubs.map((t) => t.word)).toEqual(['use first', 'made today']);
    expect(tubs.map((t) => t.tape)).toEqual([5, 6]); // Saturday grey, Sunday blue
    expect(thing(v, 'batter').n).toBe(20000);
  });
  it('keeps a tub made at 23:50 "made today" at 00:20', () => {
    const v = view([], ist('2026-12-14', '00:20'), [tub('t-late-0001', 'sambar', SUN, 8000, iso(SUN, '23:50'))]);
    expect(v.shelves.find((s) => s.id === 'chutney')!.tubs[0].word).toBe('made today');
  });
  it('says how old a tub is, and never to throw it away', () => {
    const v = view([], ist(SUN), [tub('t-thu-00001', 'coconut-chutney', '2026-12-10', 1000)]);
    expect(v.shelves.find((s) => s.id === 'chutney')!.tubs[0].word).toBe('3 days old');
    const one = view([], ist('2026-12-11'), [tub('t-thu-00002', 'coconut-chutney', '2026-12-10', 1000)]);
    expect(one.shelves.find((s) => s.id === 'chutney')!.tubs[0].word).toBe('1 day old');
  });
  it('leaves an emptied tub out', () => {
    const t = { ...tub('t-gone-0001', 'batter', SUN, 5000), gone: iso(SUN, '23:00') };
    expect(view([], ist(SUN, '23:30'), [t]).shelves.find((s) => s.id === 'batter')!.tubs).toEqual([]);
  });
  it("has podi on the store's Kitchen shelf, not in the fridge", () => {
    expect(DEFAULT_THINGS.find((t) => t.id === 'podi')!.shelf).toBe('kitchen');
    expect(DEFAULT_THINGS.filter((t) => ['batter', 'chutney', 'tea'].includes(t.shelf)).map((t) => t.id)).toEqual([
      'batter',
      'coconut-chutney',
      'tomato-chutney',
      'sambar',
      'filter-coffee',
      'masala-tea',
    ]);
  });
});

describe('setup and the weekly count', () => {
  it('starts with Packaging and moves to the fridge when the store is done', () => {
    const none = view([], ist(SUN), [], {});
    expect(none.setup).toEqual({ store: false, fridge: false, next: 'packaging' });
    expect(none.say.store).toMatchObject({ lead: "Let's fill the store.", rest: 'Start with Packaging.' });
    const some = view([], ist(SUN), [], { 'done:packaging': iso(SUN), 'done:cutlery': iso(SUN) });
    expect(some.say.store).toMatchObject({ lead: '2 of 5 shelves.', rest: 'Next: Kitchen.' });
    const store = view([], ist(SUN), [], STORE_DONE);
    expect(store.setup).toEqual({ store: true, fridge: false, next: 'batter' });
  });
  it('puts a thing counted 8 days ago on the weekly deck, and not one counted today', () => {
    const v = view([mv('bowls', 'count', 500, '2026-12-05'), mv('water-cups', 'count', 500, SUN)]);
    expect(v.weekly).toContain('bowls');
    expect(v.weekly).not.toContain('water-cups');
  });
});

describe('cleaning what the owner sends', () => {
  const every = allThings([], true);
  it('takes a good new thing at the end of its shelf', () => {
    const r = cleanThing({ shelf: 'packaging', name: 'Straws', pic: 'cups', unit: 'pc' }, 'straws', every) as Thing;
    expect(r).toMatchObject({
      id: 'straws',
      shelf: 'packaging',
      name: 'Straws',
      unit: 'pc',
      step: 10,
      pos: 4,
      custom: true,
    });
  });
  it('refuses a long name, an unknown shelf, unit or picture, and a step of 0', () => {
    const ok = { shelf: 'packaging', name: 'Straws', pic: 'cups', unit: 'pc' };
    for (const bad of [
      { ...ok, name: 'x'.repeat(31) },
      { ...ok, name: ' ' },
      { ...ok, shelf: 'garage' },
      { ...ok, unit: 'box' },
      { ...ok, pic: 'rocket' },
      { ...ok, step: 0 },
      { ...ok, step: 1.5 },
    ])
      expect(cleanThing(bad, 'straws', every)).toHaveProperty('error');
  });
  it('refuses to move a store thing into the fridge', () => {
    const r = cleanOrder([{ shelf: 'batter', ids: ['bowls'] }], every);
    expect(r).toHaveProperty('error');
    const ok = cleanOrder([{ shelf: 'cutlery', ids: ['bowls', 'spoons'] }], every) as Thing[];
    expect(ok.map((t) => [t.id, t.shelf, t.pos])).toEqual([
      ['bowls', 'cutlery', 0],
      ['spoons', 'cutlery', 1],
    ]);
  });
});
