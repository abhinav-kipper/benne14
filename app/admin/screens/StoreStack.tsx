'use client';
// The sheet on top of the Store page (Store.tsx): which one it is, and what its buttons save.
import type { MutableRefObject } from 'react';
import type { ShelfChange } from '@/lib/client';
import { qtyWords, WEEKDAYS, weekdayOf, type Recent, type ShelfId, type StoreView, type ThingView } from '@/lib/shelf';
import { AddThing } from './StoreAdd';
import { Made, madeWords, TubCard } from './StoreFridge';
import { List } from './StoreLists';
import { Got, ThingCard, Threw } from './StoreSheets';
import { byName, newKey } from './storeKit';

export type Sheet =
  | { k: 'card'; id: string }
  | { k: 'got'; id: string }
  | { k: 'threw'; id: string }
  | { k: 'add'; shelf: ShelfId; done?: (t: ThingView | null) => void }
  | { k: 'edit'; id: string; shelf: ShelfId }
  | { k: 'tub'; id: string }
  | { k: 'made'; kinds: string[]; kind?: string; qty?: number; refill?: string }
  | { k: 'list'; make: boolean };

export function StoreSheet(p: {
  sh: Sheet;
  over: boolean;
  v: StoreView;
  gone: string[]; // entries taken back, waiting out their Undo
  save: (b: ShelfChange, ok?: string) => Promise<StoreView | null>;
  say: (text: string, undo?: () => void) => void;
  hush: () => void;
  push: (s: Sheet) => void;
  pop: (k: Sheet['k']) => void;
  unmove: (r: Recent) => void;
  added: MutableRefObject<ThingView | null>; // the thing the Add sheet just put on a shelf
}) {
  const { sh, over, v, gone, save, say, push, pop, unmove, added } = p;
  const things = v.shelves.flatMap((s) => s.things.map((t) => ({ t, s })));
  const find = (id: string) => things.find((x) => x.t.id === id);
  const view = (t: ThingView): ThingView => ({ ...t, recent: t.recent.filter((r) => !gone.includes(r.key)) });
  const tubs = v.shelves.flatMap((s) => s.tubs);
  const keyed = <T extends object>(x: T) => ({ key: newKey(), by: byName(), ...x });
  const close = () => pop(sh.k);
  switch (sh.k) {
    case 'card': {
      const x = find(sh.id);
      if (!x) return null;
      return (
        <ThingCard
          key="card"
          t={view(x.t)}
          counted={x.s.done}
          close={close}
          count={async (qty) => !!(await save(keyed({ count: [{ thing: x.t.id, qty }] })))}
          bought={() => push({ k: 'got', id: x.t.id })}
          threw={() => push({ k: 'threw', id: x.t.id })}
          remove={unmove}
        />
      );
    }
    case 'got': {
      const x = find(sh.id);
      if (!x) return null;
      return (
        <Got
          key="got"
          t={x.t}
          close={close}
          save={async (qty, paid) =>
            !!(await save(
              keyed({ bought: { thing: x.t.id, qty, paid } }),
              `${x.t.name}: +${qtyWords(qty, x.t.unit)}${paid ? ' · ₹' + paid.toLocaleString('en-IN') : ''} saved`,
            ))
          }
        />
      );
    }
    case 'threw': {
      const x = find(sh.id);
      if (!x) return null;
      return (
        <Threw
          key="threw"
          t={x.t}
          close={close}
          save={async (qty, why) =>
            !!(await save(
              keyed({ threw: { thing: x.t.id, qty, why } }),
              `${x.t.name}: ${qtyWords(qty, x.t.unit)} thrown away`,
            ))
          }
        />
      );
    }
    case 'add':
    case 'edit': {
      const x = sh.k === 'edit' ? find(sh.id) : undefined;
      return (
        <AddThing
          key="add"
          shelf={sh.shelf}
          t={x?.t}
          over={over}
          close={() => {
            close();
            if (sh.k === 'add') sh.done?.(added.current);
            added.current = null;
          }}
          save={async (b) => {
            const before = new Set(things.map((y) => y.t.id));
            const r = await save({ thing: b }, x ? 'Saved' : undefined);
            if (!r) return false;
            const s = r.shelves.find((y) => y.id === b.shelf)!;
            added.current = s.things.find((y) => !before.has(y.id)) ?? null;
            if (!x) say(`${b.name} is on ${s.name}`);
            return true;
          }}
          remove={
            x
              ? async () => {
                  if (await save({ hide: x.t.id }))
                    say(`${x.t.name} removed`, () => {
                      p.hush();
                      void save({ hide: x.t.id, on: false });
                    });
                }
              : undefined
          }
        />
      );
    }
    case 'tub': {
      const u = tubs.find((y) => y.id === sh.id);
      const x = u && find(u.thing);
      if (!u || !x) return null;
      return (
        <TubCard
          key={'tub' + u.id}
          u={u}
          t={x.t}
          close={close}
          set={async (qty) => !!(await save(keyed({ tub: { id: u.id, qty } })))}
          empty={() =>
            void save(keyed({ empty: u.id }), `${x.t.name} (${WEEKDAYS[weekdayOf(u.day)].slice(0, 3)}) emptied`)
          }
          refill={() => push({ k: 'made', kinds: [u.thing], refill: u.id })}
        />
      );
    }
    case 'made': {
      const kinds = sh.kinds.map((id) => find(id)?.t).filter((t): t is ThingView => !!t);
      const old = sh.refill ? tubs.find((y) => y.id === sh.refill) : undefined;
      return (
        <Made
          key="made"
          kinds={kinds}
          kind={sh.kind}
          qty={sh.qty}
          night={v.night}
          refill={old}
          over={over}
          close={() => close()}
          save={async (thing, day, qty) => {
            const t = kinds.find((k) => k.id === thing)!;
            if (old) {
              const ok = !!(await save(keyed({ refill: { id: old.id, qty } }), madeWords(t, qty, v.night)));
              if (ok) pop('tub');
              return ok;
            }
            return !!(await save(keyed({ made: { thing, day, qty } }), madeWords(t, qty, day)));
          }}
        />
      );
    }
    case 'list': {
      const ids = sh.make ? v.toMake : v.toBuy;
      const items = ids.map((id) => find(id)?.t).filter((t): t is ThingView => !!t);
      return (
        <List
          key="list"
          make={sh.make}
          items={items}
          night={v.night}
          close={close}
          pick={(t) =>
            push(sh.make ? { k: 'made', kinds: [t.id], kind: t.id, qty: t.get ?? undefined } : { k: 'got', id: t.id })
          }
        />
      );
    }
  }
}
