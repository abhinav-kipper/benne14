'use client';
// Owner app → Today → Store (lib/shelf.ts, docs/store.md): the shop's store room and its fridge, as
// two pages side by side (Store | Fridge at the top). Things stand on wooden shelves, drawn as they
// look; Benne says the one thing to do. Every change saves at once and the page shows the answer;
// shared by every phone (it asks again every 30 seconds while open). The approved mockup is
// prototype/store.html; the look is app/admin/store.css.
import { useCallback, useEffect, useRef, useState } from 'react';
import { admin, ApiError, usePoll, type ShelfChange } from '@/lib/client';
import {
  WEEKDAYS,
  weekdayOf,
  type Recent,
  type ShelfId,
  type ShelfView,
  type StoreView,
  type ThingView,
} from '@/lib/shelf';
import { Confetti } from './ClosingParts';
import { Benne } from './StoreArt';
import { Deck, type Card, type Mode } from './StoreDeck';
import { Shelves } from './StoreShelf';
import { StoreSheet, type Sheet } from './StoreStack';
import { BackButton, Bubble, byName, newKey, NO_NET, Toast, type ToastMsg } from './storeKit';
import type { Ctx } from './shared';
import { pageScroller } from '../scroller';

const UNDO_MS = 5000;

export function Store(p: Ctx & { back: () => void }) {
  const { pin, onAuthError } = p;
  const [v, setV] = useState<StoreView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [deck, setDeck] = useState<{ mode: Mode; shelf: ShelfView | null; cards: Card[] } | null>(null);
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [gone, setGone] = useState<string[]>([]); // entries taken back, waiting out their Undo
  const [drop, setDrop] = useState<string | null>('all');
  const [hop, setHop] = useState(0);
  const [party, setParty] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const undos = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // a read that began before the latest change had its answer would put the old picture back
  const changedAt = useRef(0);
  const added = useRef<ThingView | null>(null); // the thing the Add sheet just put on a shelf
  const saving = useRef(0);

  const say = useCallback((text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), undo ? UNDO_MS : 2600);
  }, []);
  const load = useCallback(async () => {
    const started = Date.now();
    try {
      const r = await admin.shelf(pin);
      if (started < changedAt.current || saving.current > 0) return;
      setV(r);
      setErr(null);
    } catch (e) {
      onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Could not load. Check the internet.');
      return false;
    }
  }, [pin, onAuthError]);
  usePoll(load, 30_000);

  // one change; the answer is the whole view. False (and a word at the top) if it did not save.
  const save = useCallback(
    async (b: ShelfChange, ok?: string): Promise<StoreView | null> => {
      changedAt.current = Date.now();
      saving.current++;
      try {
        const r = await admin.shelfChange(pin, b);
        changedAt.current = Date.now();
        setV(r);
        if (ok) say(ok);
        return r;
      } catch (e) {
        onAuthError(e);
        say(e instanceof ApiError && (e.status < 500 || e.status === 503) ? e.message : NO_NET);
        return null;
      } finally {
        saving.current--;
      }
    },
    [pin, onAuthError, say],
  );
  const keyed = <T extends object>(x: T) => ({ key: newKey(), by: byName(), ...x });

  // an entry swiped away is taken back once its Undo is gone, or when the page closes
  const unmove = (r: Recent) => {
    setGone((g) => [...g, r.key]);
    const send = () => {
      undos.current.delete(r.key);
      void save({ unmove: r.key }).finally(() => setGone((g) => g.filter((k) => k !== r.key)));
    };
    undos.current.set(r.key, setTimeout(send, UNDO_MS));
    say('Entry removed', () => {
      clearTimeout(undos.current.get(r.key));
      undos.current.delete(r.key);
      setGone((g) => g.filter((k) => k !== r.key));
      setToast(null);
    });
  };
  useEffect(
    () => () => {
      for (const [k, t] of undos.current) {
        clearTimeout(t);
        void admin.shelfChange(pin, { unmove: k }).catch(() => {});
      }
    },
    [pin],
  );

  if (!v)
    return (
      <section className="st" data-testid="store">
        <header>
          <BackButton back={p.back} />
        </header>
        <p className="note">{err ?? 'Opening the store…'}</p>
      </section>
    );

  const things = v.shelves.flatMap((s) => s.things.map((t) => ({ t, s })));
  const find = (id: string) => things.find((x) => x.t.id === id);
  const fridge = v.shelves.filter((s) => s.area === 'fridge');
  const tubs = fridge.flatMap((s) => s.tubs);
  const push = (s: Sheet) => setSheets((x) => [...x, s]);
  const pop = (k: Sheet['k']) => setSheets((x) => x.filter((s) => s.k !== k));
  const setupStore = !v.setup.store;
  const setupFridge = !v.setup.fridge;
  const hopNow = () => setHop((h) => h + 1);

  const fill = (s: ShelfView) => {
    if (s.area === 'fridge') {
      const first = !fridge.some((f) => f.done);
      setDeck({ mode: 'setup', shelf: s, cards: [...(first ? [{ kind: 'tape' } as Card] : []), { kind: 'more' }] });
    } else
      setDeck({
        mode: 'setup',
        shelf: s,
        cards: [...s.things.map((t) => ({ kind: 'thing', t }) as Card), { kind: 'more' }],
      });
  };
  const weekly = () => {
    const cards = v.weekly
      .map((id) => find(id))
      .filter(Boolean)
      .map((x) => ({ kind: 'thing', t: x!.t }) as Card);
    if (!cards.length) return say('Nothing to count this week');
    setDeck({ mode: 'weekly', shelf: null, cards });
  };
  const nightCheck = () => {
    const cards = [...tubs]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((u) => ({ kind: 'tub', u, t: find(u.thing)!.t }) as Card);
    if (!cards.length) return say('The fridge is empty');
    setDeck({ mode: 'night', shelf: null, cards });
  };
  const shelfDone = async (s: ShelfView) => {
    const r = await save({ done: s.id });
    if (!r) return;
    setDrop(s.id);
    hopNow();
    const all = s.area === 'store' ? r.setup.store : r.setup.fridge;
    if (all) setParty(true);
    else say(s.area === 'store' ? `${s.name} is on the shelf` : `${s.name} is done`);
  };

  const store = v.shelves.filter((s) => s.area === 'store');
  const happy = v.toBuy.every((id) => (find(id)?.t.daysLeft ?? 9) > 2);
  const shelfProps = {
    v,
    drop,
    open: (t: ThingView) => push({ k: 'card', id: t.id }),
    fill,
    add: (s: ShelfView) => push({ k: 'add', shelf: s.id }),
    edit: (t: ThingView, s: ShelfView) => push({ k: 'edit', id: t.id, shelf: s.id }),
    move: (order: { shelf: ShelfId; ids: string[] }[], name: string, to: string | null) => {
      setDrop(null);
      void save({ order }, to ? `${name} moved to ${to}` : `${name} moved`);
    },
    tub: (u: { id: string }) => push({ k: 'tub', id: u.id }),
    made: (s: ShelfView) => push({ k: 'made', kinds: s.things.map((t) => t.id) }),
    makeList: () => push({ k: 'list', make: true }),
  };
  const benne = (
    <button className={'benne' + (hop ? ' hop' : '')} key={hop} type="button" aria-label="Benne" onClick={hopNow}>
      <Benne happy={happy} />
    </button>
  );
  const deckShelf = deck?.shelf ? (v.shelves.find((s) => s.id === deck.shelf!.id) ?? deck.shelf) : null;

  return (
    <section className={'st' + (page === 1 ? ' cold' : '')} data-testid="store">
      <header>
        <BackButton back={p.back} />
        <div className="st-tabs" role="tablist">
          {['Store', 'Fridge'].map((n, i) => (
            <button
              key={n}
              type="button"
              role="tab"
              aria-selected={page === i}
              className={'tab' + (page === i ? ' on' : '')}
              onClick={() => {
                setPage(i);
                setDrop(null);
                pageScroller().scrollTo({ top: 0 });
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="when">{WEEKDAYS[weekdayOf(v.night)]}</div>
      </header>
      {!v.ready && <p className="note">{'The store needs database update 0031_shelf. Run it in Supabase first.'}</p>}
      <div className="pages" style={{ transform: `translateX(${-50 * page}%)` }}>
        <div className="page" aria-hidden={page !== 0}>
          <div className="host">
            {benne}
            <Bubble
              say={v.say.store}
              done={store.filter((s) => s.done).length}
              of={store.length}
              setup={setupStore}
              id="store-say"
            />
          </div>
          <Shelves {...shelfProps} area="store" />
        </div>
        <div className="page fpage" aria-hidden={page !== 1}>
          <div className="host">
            {benne}
            <Bubble
              say={v.say.fridge}
              done={fridge.filter((s) => s.done).length}
              of={fridge.length}
              setup={setupFridge}
              id="fridge-say"
            />
          </div>
          <Shelves {...shelfProps} area="fridge" />
        </div>
      </div>
      {(page === 0 ? !setupStore : !setupFridge) && (
        <div className="foot" data-testid="store-foot">
          <div>
            {page === 0 ? (
              <>
                <button className="btn plain" type="button" onClick={() => push({ k: 'list', make: false })}>
                  To buy<span className="count">{v.toBuy.length}</span>
                </button>
                <button className="btn main" type="button" onClick={weekly}>
                  Weekly count
                </button>
              </>
            ) : (
              <>
                <button className="btn plain" type="button" onClick={() => push({ k: 'list', make: true })}>
                  To make
                </button>
                <button className="btn main" type="button" onClick={nightCheck}>
                  Night check
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {deck && (
        <Deck
          mode={deck.mode}
          shelf={deckShelf}
          cards={deck.cards}
          tubsHere={deckShelf?.tubs.length ?? 0}
          close={() => setDeck(null)}
          count={(t, qty) => void save(keyed({ count: [{ thing: t.id, qty }] }))}
          hide={(t) => void save({ hide: t.id })}
          addThing={() => new Promise((res) => push({ k: 'add', shelf: deck.shelf!.id, done: res }))}
          addTub={() => push({ k: 'made', kinds: deckShelf!.things.map((t) => t.id) })}
          done={shelfDone}
          night={(list) => {
            if (list.length)
              void save(keyed({ night: list }), `${list.length} ${list.length === 1 ? 'tub' : 'tubs'} checked`);
          }}
        />
      )}
      {sheets.map((sh, i) => (
        <StoreSheet
          key={sh.k}
          sh={sh}
          over={i > 0 || !!deck}
          v={v}
          gone={gone}
          save={save}
          say={say}
          hush={() => setToast(null)}
          push={push}
          pop={pop}
          unmove={unmove}
          added={added}
        />
      ))}
      {party && <Confetti done={() => setParty(false)} />}
      <Toast msg={toast} />
    </section>
  );
}
