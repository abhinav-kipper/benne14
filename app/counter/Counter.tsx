'use client';
// The staff's counter app (docs/counter.md): card and cash orders waiting at the counter, each with
// one button to confirm the money once it is in, and a link for a customer who left. Nothing else.
import { useEffect, useRef, useState } from 'react';
import { counterAsk, type CounterAction, type CounterOrder } from '@/lib/counter';
import { api, ApiError, chime, forget, keep, kept, usePoll } from '@/lib/client';
import { counterApi } from '@/lib/client/counter';

const PIN = 'benne14.counterPin';
const PIN_COOKIE = 'b14cp';
const EVERY_MS = 3000;

const ago = (iso: string, now: number) => {
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  return m < 1 ? 'ordered just now' : `ordered ${m} min ago`;
};

const Tick = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M5 12.5l4.5 4.5L19 7.5"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const CashIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <circle cx="12" cy="12" r="2.6" />
  </svg>
);
const CardIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <rect x="2.5" y="5.5" width="19" height="13" rx="2" />
    <path d="M2.5 10h19M6 15h4" />
  </svg>
);

function Pad({ onPin }: { onPin: (p: string) => void }) {
  const [v, setV] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = async (p: string) => {
    setBusy(true);
    try {
      await api.checkPin(p, 'staff');
      onPin(p);
    } catch (e) {
      setMsg(
        e instanceof ApiError && e.status === 401
          ? 'Wrong PIN. Try again.'
          : e instanceof ApiError && e.status === 429
            ? e.message
            : 'No internet. Try again.',
      );
      setV('');
    } finally {
      setBusy(false);
    }
  };
  const press = (d: string) => {
    if (busy) return;
    setMsg(null);
    const n = d === '⌫' ? v.slice(0, -1) : (v + d).slice(0, 4);
    setV(n);
    if (n.length === 4 && v.length === 3) void check(n);
  };
  return (
    <div className="ctr-pin" data-testid="counter-pin">
      <h2>Kitchen PIN</h2>
      <div className="ctr-dots">
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={i < v.length ? 'f' : ''} />
        ))}
      </div>
      <div className="ctr-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((d, i) =>
          d ? (
            <button key={i} onClick={() => press(d)} disabled={busy} aria-label={d === '⌫' ? 'Delete' : d}>
              {d}
            </button>
          ) : (
            <span key={i} />
          ),
        )}
      </div>
      <p className="ctr-msg" data-testid="counter-pin-msg">
        {busy ? 'Checking…' : msg}
      </p>
      <p className="ctr-foot">Asked once on this phone, then remembered</p>
    </div>
  );
}

type Ask = { o: CounterOrder; action: CounterAction };

export default function Counter() {
  const [pin, setPin] = useState<string | null>(null);
  const [ready, setReady] = useState(false); // storage read: until then, neither pad nor list
  const [list, setList] = useState<CounterOrder[] | null>(null);
  const [offline, setOffline] = useState<string | null>(null); // why the list cannot be fetched
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const seen = useRef<Set<string> | null>(null);
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    try {
      setPin(kept(PIN, PIN_COOKIE).value);
    } catch {
      // no storage: the PIN is asked each time
    }
    setReady(true);
    const t = setInterval(() => setNow(Date.now()), 30_000);
    // Browsers allow sound only after a tap: the first tap anywhere opens it.
    const open = () => {
      if (audio.current) return;
      try {
        audio.current = new AudioContext();
      } catch {
        // no sound on this phone
      }
    };
    window.addEventListener('pointerdown', open);
    return () => {
      clearInterval(t);
      window.removeEventListener('pointerdown', open);
    };
  }, []);

  const show = (next: CounterOrder[]) => {
    // a short sound for an order that was not there before (not for the first list)
    if (seen.current && next.some((o) => !seen.current!.has(o.id))) chime(audio.current);
    seen.current = new Set(next.map((o) => o.id));
    setList(next);
  };
  const signOut = () => {
    forget(PIN, PIN_COOKIE);
    setPin(null);
    setList(null);
    seen.current = null;
  };

  usePoll(
    async () => {
      if (!pin) return;
      try {
        show(await counterApi.list(pin));
        setOffline(null);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return signOut(); // the kitchen PIN was changed
        // too many wrong PINs from this address: the server's own words say for how long
        setOffline(e instanceof ApiError && e.status === 429 ? e.message : 'No connection. Trying again…');
        throw e;
      }
    },
    EVERY_MS,
    !!pin,
  );

  const act = async () => {
    if (!ask || !pin || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await counterApi.act(pin, ask.o.id, ask.action, ask.o.total);
      const how = ask.o.payMethod === 'cash' ? 'cash' : 'card';
      setDone(
        ask.action === 'paid'
          ? `Order ${r.token} · ₹${ask.o.total} ${how} confirmed. Sent to the kitchen.`
          : `Order ${r.token} cancelled. The customer left.`,
      );
      setAsk(null);
      if (r.waiting) show(r.waiting);
      else void counterApi.list(pin).then(show, () => {});
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setAsk(null);
        return signOut(); // the kitchen PIN was changed: ask for it again
      }
      // Already done on another phone, or the amount changed: the server says which. No answer at all
      // may still have reached the server, so the list is asked for again before anything else.
      setErr(
        e instanceof ApiError && (e.status === 409 || e.status === 400)
          ? e.message
          : e instanceof ApiError
            ? 'Something went wrong. If the order is still on the list, try again.'
            : 'No internet. If the order is still on the list, try again.',
      );
      // and once the list is in, a sheet for an order no longer on it closes (the message stays)
      const gone = ask.o.id;
      void counterApi.list(pin).then(
        (now) => {
          show(now);
          if (!now.some((o) => o.id === gone)) setAsk(null);
        },
        () => {},
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), 6000);
    return () => clearTimeout(t);
  }, [done]);

  if (!ready) return <div className="ctr" />;
  return (
    <div className="ctr">
      <header className="ctr-top">
        <div className="ctr-logo">
          Benne <i>14</i>
        </div>
        <div className="ctr-tag">Counter</div>
      </header>

      {!pin ? (
        <Pad
          onPin={(p) => {
            keep(PIN, PIN_COOKIE, p);
            setPin(p);
          }}
        />
      ) : (
        <main className="ctr-main">
          {offline && (
            <div className="ctr-note bad" data-testid="counter-offline">
              {offline}
            </div>
          )}
          {!ask && err && (
            <div className="ctr-note bad" data-testid="counter-error">
              {err}
            </div>
          )}
          {done && (
            <div className="ctr-note ok" data-testid="counter-done" role="status">
              <Tick size={18} /> {done}
            </div>
          )}
          {list === null ? (
            <div className="ctr-empty">Loading…</div>
          ) : list.length === 0 ? (
            <div className="ctr-empty" data-testid="counter-empty">
              <div>
                <span className="ctr-empty-tick">
                  <Tick size={60} />
                </span>
                <b>Nothing waiting</b>
                New card and cash orders show up here by themselves.
              </div>
            </div>
          ) : (
            <>
              <h2 className="ctr-h">Waiting for payment · {list.length}</h2>
              {list.map((o) => {
                const w = counterAsk(o);
                return (
                  <section className="ctr-card" key={o.id} data-testid={`counter-${o.token}`}>
                    <div className="ctr-ord">
                      <div className="ctr-tok">{o.token}</div>
                      <div className="ctr-who">
                        <b>{o.customerName ?? (o.type === 'dine_in' ? 'Table order' : 'Takeaway')}</b>
                        <span>
                          {o.itemCount} {o.itemCount === 1 ? 'item' : 'items'} · {ago(o.createdAt, now)}
                        </span>
                      </div>
                    </div>
                    <div className={`ctr-pay ${o.payMethod}`}>
                      <span className="ctr-how">
                        {o.payMethod === 'cash' ? <CashIcon /> : <CardIcon />}
                        {o.payMethod === 'cash' ? 'Cash' : 'Card'}
                      </span>
                      <div className="ctr-sum">₹{o.total}</div>
                      <div className="ctr-hint">
                        {o.payMethod === 'cash' ? 'Take this much in cash' : `Type ₹${o.total} on the card machine`}
                      </div>
                    </div>
                    <button
                      className="ctr-go"
                      data-testid={`counter-confirm-${o.token}`}
                      onClick={() => {
                        setErr(null);
                        setAsk({ o, action: 'paid' });
                      }}
                    >
                      <span className="ctr-ck">
                        <Tick />
                      </span>
                      <span className="ctr-tx">
                        <b>{w.button}</b>
                        <small>{w.sub}</small>
                      </span>
                      <span className="ctr-ar" aria-hidden="true">
                        ›
                      </span>
                    </button>
                    <button
                      className="ctr-left"
                      data-testid={`counter-left-${o.token}`}
                      onClick={() => {
                        setErr(null);
                        setAsk({ o, action: 'left' });
                      }}
                    >
                      Customer left without paying
                    </button>
                  </section>
                );
              })}
            </>
          )}
        </main>
      )}

      {ask && (
        <>
          <div
            className="ctr-dim"
            onClick={() => {
              if (busy) return;
              setAsk(null);
              setErr(null);
            }}
          />
          <div className="ctr-sheet" role="dialog" aria-modal="true" data-testid="counter-sheet">
            <div className="ctr-grab" />
            <div className="ctr-tag">
              Order {ask.o.token}
              {ask.o.customerName ? ` · ${ask.o.customerName}` : ''}
            </div>
            {ask.action === 'paid' ? (
              <>
                <h3>{counterAsk(ask.o).question}</h3>
                <p>The order goes to the kitchen, and the owner is told it was confirmed here.</p>
              </>
            ) : (
              <>
                <h3>Customer left without paying?</h3>
                <p>The order is cancelled and never reaches the kitchen. The owner is told.</p>
              </>
            )}
            {err && (
              <div className="ctr-note bad" data-testid="counter-error">
                {err}
              </div>
            )}
            <button
              className={`ctr-yes ${ask.action === 'left' ? 'red' : ''}`}
              data-testid="counter-yes"
              onClick={act}
              disabled={busy}
            >
              {busy ? 'Saving…' : ask.action === 'paid' ? counterAsk(ask.o).yes : `Yes, cancel order ${ask.o.token}`}
            </button>
            <button
              className="ctr-no"
              data-testid="counter-no"
              onClick={() => {
                setAsk(null);
                setErr(null);
              }}
              disabled={busy}
            >
              {ask.action === 'paid' ? 'Not yet' : 'No, keep it'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
