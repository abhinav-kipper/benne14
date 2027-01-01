'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { allGiven, givenOf, nextGiven, type Order, type OrderStatus } from '@/lib/orders';
import { PinGate } from '@/components/PinGate';
import {
  api,
  ApiError,
  BUSY_MS,
  useAutoReload,
  useChallengeHeal,
  useAwake,
  useFreshIds,
  useHoldToReload,
  useLiveOrders,
  useNightlyReload,
  useWatch,
  forget,
  keep,
  kept,
} from '@/lib/client';
import { Check, List, Speaker, Undo } from './icons';
import { Chit } from './Chit';
import { History } from './History';
import { Pass } from './Pass';
import { Tray } from './Tray';
import { useKitchenMenu, useKitchenSound, useRailOverflow } from './hooks';

const DOWN_AFTER_MS = 20_000;
// With no order being paid for, cooked or waiting, the kitchen asks this often instead of every 3 s.
const QUIET_MS = 5000;
const PIN_KEY = 'benne14.staffPin';
const PIN_COOKIE = 'b14staff'; // the tablet's browser empties its storage: lib/client/keep.ts
const NARROW_FROM = 5; // this many orders on the rail → narrower chits, so five fit instead of four

const UNDO_TEXT: Partial<Record<OrderStatus, string>> = {
  cooking: 'started',
  ready: 'ready',
  handed_over: 'handed over',
};

export default function Kitchen() {
  const [pin, setPin] = useState<string | null>(null);
  const [pinChecked, setPinChecked] = useState(false);
  const [pinNote, setPinNote] = useState<string | null>(null);
  useEffect(() => {
    try {
      setPin(kept(PIN_KEY, PIN_COOKIE).value);
    } catch {
      // no storage: the PIN is asked for each time
    }
    setPinChecked(true);
  }, []);

  // The server refused the PIN (it was changed in Vercel): forget it everywhere and ask again.
  const pinRefused = useCallback(() => {
    forget(PIN_KEY, PIN_COOKIE);
    setPinNote('The PIN was changed. Enter the new PIN.');
    setPin(null);
  }, []);
  // The kitchen's list needs its PIN; nothing is asked until the PIN is known.
  const { orders, setOrders, online, refresh, noteLocalChange } = useLiveOrders(BUSY_MS, QUIET_MS, pin, pinRefused);
  // The tablet asks for its key (lib/client/api.ts staffHeaders) when it loads, and once a minute
  // until it has one: the key is what keeps this screen working if someone's wrong PINs get the
  // shop's address locked.
  useEffect(() => {
    if (!pin) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      if (stop || (await api.knowDevice(pin)) || stop) return;
      timer = setTimeout(ask, 60_000);
    };
    void ask();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [pin]);
  // Clock starts in the browser only: a time rendered at build/server time would never match (React #418).
  const [now, setNow] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  // Orders live on the server, so the kitchen can reload soon after a new version is out. Each of the
  // shop's screens takes its own moment for that (lib/client/screen.ts): the kitchen's window is the earliest.
  useAutoReload(true, [0, 20_000]);
  useNightlyReload();
  useChallengeHeal(); // shut out by the host's browser check: reload and pass it
  useAwake();
  useWatch('kitchen');
  const holdLogo = useHoldToReload();
  // A short blip only shows the small "reconnecting" note. After DOWN_AFTER_MS with no answer, new
  // orders are plainly not arriving: say so across the whole screen until the connection is back.
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (online) {
      setDown(false);
      return;
    }
    const t = setTimeout(() => setDown(true), DOWN_AFTER_MS);
    return () => clearTimeout(t);
  }, [online]);

  const { wantSound, unlocked, toggleSound, flash } = useKitchenSound(orders);

  const [toast, setToast] = useState<{ text: string; undo?: { id: string; to: OrderStatus }; err?: boolean } | null>(
    null,
  );
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const move = async (o: Order, to: OrderStatus, undoable = true) => {
    if (!pin) return;
    // Ready (or any move off the rail) while taps on this order are still on their way: the order is
    // going where the cook sent it, so the taps not yet sent are dropped, quietly, and the move waits
    // for the one already out, so the two never reach the server the wrong way round.
    const q = taps.current.get(o.id);
    if (q && to !== 'cooking') q.stop = q.quiet = true;
    noteLocalChange();
    setOrders(
      (cur) =>
        cur?.map((x) =>
          x.id === o.id ? { ...x, status: to, readyAt: to === 'ready' ? new Date().toISOString() : x.readyAt } : x,
        ) ?? cur,
    );
    let from = o.status;
    try {
      if (q) {
        await q.tail; // never rejects
        from = q.was; // what the server holds once the taps are in: a first tap had made it "cooking", or not
      }
      await api.setStatus(o.id, to, pin, from);
      noteLocalChange();
      setToast(
        undoable && UNDO_TEXT[to] ? { text: `Order ${o.token} ${UNDO_TEXT[to]}`, undo: { id: o.id, to: from } } : null,
      );
    } catch (e) {
      failed(e);
    }
    refresh();
  };
  const failed = (e: unknown) => {
    // Only a PIN the server now rejects (e.g. changed in Vercel) sends the cook back to the PIN screen.
    if (e instanceof ApiError && e.status === 401) pinRefused();
    setToast({ text: e instanceof ApiError ? e.message : 'No internet. Tap again.', err: true });
  };

  // A long order goes out in parts, a plate at a time: each tap on a line says one more of that dish
  // is given (the TV shows the order as part ready, "2 of 5"), and a tap on a finished line takes the
  // line back. The last plate makes the whole order ready. Kept on the server so every screen agrees.
  //
  // Taps come faster than answers, so each order being tapped has a queue: `given` is what this
  // tablet has tapped it up to (the next tap counts on from there, not from an answer that is a tap
  // behind), `base` what the server last confirmed, and `tail` sends the taps one after another, so
  // two can never reach the server the wrong way round. Each tap says the count it started from, and
  // the server refuses it if the line holds something else. After a tap that fails nothing more of
  // that queue is sent, and the chit goes back to what the server confirmed: what the cook sees is
  // what the TV says.
  type Taps = {
    given: number[];
    base: number[];
    was: OrderStatus;
    tail: Promise<void>;
    last: Order | null;
    err: unknown;
    stop: boolean;
    quiet: boolean;
  };
  // The cook counts taps, and one tap too many on a line just finished would take the whole line
  // back: a tap on a finished line counts only when the line has been left alone for this long.
  const TAKE_BACK_AFTER_MS = 1500;
  const lastTap = useRef(new Map<string, number>());
  const taps = useRef(new Map<string, Taps>());
  const tick = (o: Order, line: number) => {
    if (!pin) return;
    const open = taps.current.get(o.id);
    if (open?.stop) return; // a tap of this queue failed: the chit is about to go back to the server's count
    const from = (open?.given ?? givenOf(o))[line];
    const key = `${o.id}:${line}`;
    const at = Date.now();
    if (from >= o.lines[line].qty && at - (lastTap.current.get(key) ?? 0) < TAKE_BACK_AFTER_MS) return;
    lastTap.current.set(key, at);
    const t: Taps = open ?? {
      given: givenOf(o),
      base: givenOf(o),
      was: o.status,
      tail: Promise.resolve(),
      last: null,
      err: null,
      stop: false,
      quiet: false,
    };
    taps.current.set(o.id, t);
    const count = nextGiven(from, o.lines[line].qty);
    const given = t.given.map((g, i) => (i === line ? count : g));
    t.given = given;
    noteLocalChange();
    setOrders((cur) => cur?.map((x) => (x.id === o.id ? { ...x, given, status: 'cooking' } : x)) ?? cur);
    const run: Promise<void> = t.tail.then(async () => {
      if (!t.stop) {
        try {
          t.last = await api.setGiven(o.id, line, count, pin, from);
          t.base = givenOf(t.last);
          t.was = t.last.status;
          noteLocalChange();
        } catch (e) {
          t.err = e;
          t.stop = true;
        }
      }
      if (t.tail !== run) return; // a later tap on this order is still to be sent, or skipped
      taps.current.delete(o.id);
      noteLocalChange();
      if (t.quiet) return; // the order was moved meanwhile (Ready): move() takes it from here
      if (t.stop) {
        // back to what the server confirmed
        const { base, was } = t;
        const onRail = (x: Order) => x.id === o.id && (x.status === 'new' || x.status === 'cooking');
        setOrders((cur) => cur?.map((x) => (onRail(x) ? { ...x, given: base, status: was } : x)) ?? cur);
        failed(t.err);
        refresh();
        return;
      }
      const saved = t.last!;
      // By the server's ticks, not this tablet's: another tablet may have ticked or unticked a line.
      if (allGiven(saved)) await move(saved, 'ready');
      else {
        setOrders((cur) => cur?.map((x) => (x.id === o.id ? saved : x)) ?? cur);
        refresh();
      }
    });
    t.tail = run;
  };

  // What this tablet has tapped shows at once and stays, whatever an answer that is a tap behind says.
  const list = (orders ?? []).map((o) => {
    const q = taps.current.get(o.id);
    return q && !q.stop && (o.status === 'new' || o.status === 'cooking') ? { ...o, given: q.given } : o;
  });
  const rail = list.filter((o) => o.status === 'new' || o.status === 'cooking');
  const ready = list
    .filter((o) => o.status === 'ready')
    .sort((a, b) => (b.readyAt ?? '').localeCompare(a.readyAt ?? ''));
  const [showHistory, setShowHistory] = useState(false);

  const { railRef, hidden, countHidden, scrollRail } = useRailOverflow(rail.length);
  const fresh = useFreshIds(list.map((o) => `${o.id}:${o.status === 'cooking' ? 'new' : o.status}`));
  const isFresh = (o: Order) => fresh.has(`${o.id}:${o.status === 'cooking' ? 'new' : o.status}`);
  const { dishes, menu } = useKitchenMenu(rail);
  const clock = !now
    ? ''
    : new Date(now).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Kolkata',
      });

  return (
    <div className="kitchen">
      <div className="top">
        <div className="logo" {...holdLogo}>
          Benne <i>14</i>
        </div>
        <button className={`ibtn ${wantSound ? 'on' : 'ask'}`} data-testid="sound" onClick={toggleSound}>
          <Speaker />
          {wantSound ? 'Sound on' : 'Turn on sound'}
        </button>
        <button className="ibtn" onClick={() => setShowHistory(true)} data-testid="open-history">
          <List />
          Today&apos;s orders
        </button>
        {wantSound && !unlocked && (
          <span className="soundbar" data-testid="soundbar">
            Tap anywhere to turn the sound on
          </span>
        )}
        {!online && (
          <span className="net">
            <i />
            No internet, reconnecting…
          </span>
        )}
        <div className="clock">{clock}</div>
      </div>
      {down && (
        <div className="netdown" role="alert" data-testid="netdown">
          <b>No connection: new orders are NOT arriving.</b> Check the Wi-Fi, or tell the counter to take orders by
          hand.
        </div>
      )}

      <div className="railcell">
        <div className="railwrap" ref={railRef} onScroll={countHidden}>
          <div className="rail" />
          <div className={`chits ${rail.length >= NARROW_FROM ? 'narrow' : ''}`}>
            {rail.map((o) => (
              <Chit
                key={o.id}
                o={o}
                now={now}
                fresh={isFresh(o)}
                onGo={() => move(o, o.status === 'new' ? 'cooking' : 'ready')}
                onTick={(line) => tick(o, line)}
                menu={menu}
              />
            ))}
          </div>
          {orders && rail.length === 0 && (
            <div className="empty">
              <div>
                <b>No orders right now</b>New orders drop onto this rail with a chime.
              </div>
            </div>
          )}
        </div>
        {hidden.left > 0 && (
          <button className="railtab left" onClick={() => scrollRail(-1)} data-testid="rail-earlier">
            ‹ <b>{hidden.left}</b> earlier
          </button>
        )}
        {hidden.right > 0 && (
          <button className="railtab right" onClick={() => scrollRail(1)} data-testid="rail-more">
            <b>+{hidden.right}</b> more ›
          </button>
        )}
      </div>
      {flash > 0 && <div className="flash" key={flash} />}

      <Pass ready={ready} now={now} isFresh={isFresh} onMove={move} />

      <Tray rail={rail} dishes={dishes} menu={menu}>
        {toast && (
          <div className={`toast ${toast.err ? 'err' : ''}`}>
            {!toast.err && <Check />}
            {toast.text}
            {toast.undo && (
              <button
                onClick={() => {
                  const u = toast.undo!;
                  const o = list.find((x) => x.id === u.id);
                  setToast(null);
                  if (o) move({ ...o, status: o.status }, u.to, false);
                }}
              >
                <Undo />
                Undo
              </button>
            )}
          </div>
        )}
      </Tray>

      {showHistory && (
        <History
          pin={pin}
          onClose={() => setShowHistory(false)}
          onRecall={(o) => move(o, 'ready', false)}
          onUnready={(o) => move(o, 'cooking', false)}
        />
      )}
      {/* a test run's orders are on the rail (owner app → Technical detail); one already handed over
          is off the rail, so it no longer keeps the bar up (owner, 2026-12-04) */}
      {(orders ?? []).some((o) => o.test && o.status !== 'handed_over') && (
        <div className="testbar" data-testid="kitchen-testbar">
          Test run<small>Orders marked T are tests.</small>
        </div>
      )}
      {pinChecked && !pin && (
        <PinGate
          title="Kitchen"
          note={pinNote}
          onPin={(p) => {
            keep(PIN_KEY, PIN_COOKIE, p);
            setPinNote(null);
            setPin(p);
          }}
        />
      )}
    </div>
  );
}
