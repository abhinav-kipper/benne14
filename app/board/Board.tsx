'use client';
import { useEffect, useState } from 'react';
import { useMenu } from '@/components/Catalog';
import { itemById, photoFor, type MenuItem } from '@/lib/menu';
import { isPartReady, minutesSince, partLabel, parts, readySince } from '@/lib/orders';
import {
  BUSY_MS,
  useAutoReload,
  useCollected,
  useHoldToReload,
  useLiveOrders,
  useNightlyReload,
  useWatch,
} from '@/lib/client';
import { useBoardAwake } from './awake';
import { newsWatch, useHeld } from './hold';
import { useBoardSound } from './sound';

const PROMOS = ['ghee-podi-thatte-idli', 'ghee-podi-benne-dosa', 'medu-vada'];
const PREP_MAX = 12; // orders being made that fit the narrow column; past that the last tile says "+N more"
const SIDE_MAX = 4; // lines beside the number on a small ticket; a longer order ends in "+N more"
const DONE_MAX = 5; // collected numbers that fit under it
// Without an answer for this long, the TV says "reconnecting". Two missed answers in a row, with the
// waits between tries, are about seven seconds: those pass unseen.
const RECONNECT_AFTER_MS = 8000;
// With no order being paid for, cooked or waiting, the TV asks this often instead of every 3 s.
const QUIET_MS = 15_000;
const MINI_MAX = 24; // ready orders shown besides the big one; past that the last tile says "+N"

const Bell = () => (
  <svg viewBox="0 0 34 34">
    <g fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round">
      <path d="M4 26h26M7 26a10 10 0 0 1 20 0M17 13v3M14 10h6" />
    </g>
  </svg>
);
const Tick = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
const Speaker = ({ on }: { on: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M11 5 6 9H3v6h3l5 4z" />
    {on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
  </svg>
);
// The stamp on a test run's ticket.
const TestStamp = () => <div className="teststamp">Test order</div>;

const Flame = () => (
  <svg viewBox="0 0 24 24">
    <path fill="currentColor" d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-4-1-6 1-9z" />
  </svg>
);

// A small part-ready ticket's list: every dish, the ready ones first, cut to what fits.
type SideLine = { qty: number; name: string; given: number; ready: boolean } | { more: number };
function sideLines(p: ReturnType<typeof parts>): SideLine[] {
  const all = [...p.ready.map((l) => ({ ...l, ready: true })), ...p.coming.map((l) => ({ ...l, ready: false }))];
  return all.length <= SIDE_MAX ? all : [...all.slice(0, SIDE_MAX - 1), { more: all.length - (SIDE_MAX - 1) }];
}
// The big ticket's list: the same, cut to the lines that fit beside it at this size.
function heroLines(p: ReturnType<typeof parts>, max: number): SideLine[] {
  const all = [...p.ready.map((l) => ({ ...l, ready: true })), ...p.coming.map((l) => ({ ...l, ready: false }))];
  return all.length <= max ? all : [...all.slice(0, max - 1), { more: all.length - (max - 1) }];
}

export default function Board() {
  const [news] = useState(newsWatch);
  const { orders: live, online } = useLiveOrders(BUSY_MS, QUIET_MS, 'wall', undefined, news);
  // what is announced, a few seconds behind the kitchen's taps (hold.ts); everything below draws this
  const orders = useHeld(live);
  // "reconnecting" is for customers to know the numbers may be stale. One missed answer is not that:
  // on the shop's Wi-Fi it happens every few seconds and the next answer is a few seconds behind. The
  // sign shows once the TV has gone RECONNECT_AFTER_MS without an answer, and goes with the next one.
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (online) {
      setStale(false);
      return;
    }
    const t = setTimeout(() => setStale(true), RECONNECT_AFTER_MS);
    return () => clearTimeout(t);
  }, [online]);
  // The Collected row changes only when an order leaves the live list, so it is fetched then.
  const liveIds = (live ?? [])
    .filter((o) => o.status !== 'handed_over')
    .map((o) => o.id)
    .join();
  const done = useCollected(60_000, liveIds);
  const sound = useBoardSound(orders);
  // Nothing is typed on the TV, so it can reload by itself for a new version: last of the shop's
  // screens, and never while the host is challenging it. A TV's browser may not pass that check (the
  // shop's does not), and a reload would then leave the host's error page on the wall: it keeps
  // showing what it has, says "reconnecting", and waits (no useChallengeHeal here, on purpose).
  useAutoReload(true, [60_000, 180_000], true);
  useNightlyReload(true, 10, true);
  const health = useBoardAwake(); // stays awake, and says how that is going with each "I'm here"
  useWatch('board', health);
  const holdLogo = useHoldToReload();
  // Promo prices and names follow the owner's menu changes within half a minute, and a dish that is
  // sold out today is not advertised.
  const { catalog, reload } = useMenu();
  useEffect(() => {
    reload();
    const t = setInterval(reload, 30_000);
    return () => clearInterval(t);
  }, [reload]);
  const [now, setNow] = useState(0); // set in the browser; a server-rendered time would mismatch (React #418)
  const [promo, setPromo] = useState(0);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => {
      setNow(Date.now());
      setPromo((p) => p + 1);
    }, 8000);
    return () => clearInterval(t);
  }, []);

  const list = orders ?? [];
  // To collect: orders that are ready, and orders with some dishes ready (part ready). The one that
  // changed last is the big ticket, so each newly ready plate is announced with its list.
  const ready = list
    .filter((o) => o.status === 'ready' || isPartReady(o))
    .sort((a, b) => readySince(b).localeCompare(readySince(a)));
  // Being made: nothing to collect yet. An order is in one place only.
  const prep = list.filter((o) => (o.status === 'new' || o.status === 'cooking') && !isPartReady(o));
  const prepShown = prep.length <= PREP_MAX ? prep.length : PREP_MAX - 1;
  const hero = ready[0];
  const heroParts = hero && isPartReady(hero) ? parts(hero) : null;
  // Everyone whose order is ready must find their number: the newest is big, the rest sit below and
  // get smaller as they grow in number (0: two large tickets, 1: up to 6, 2: up to 12, 3: up to 24).
  const rest = ready.slice(1);
  const tier = rest.length <= 2 ? 0 : rest.length <= 6 ? 1 : rest.length <= 12 ? 2 : 3;
  const shown = rest.length > MINI_MAX ? rest.slice(0, MINI_MAX - 1) : rest;
  // Hidden and sold-out dishes drop out; dishes the owner added (with a photo) join the rotation.
  const promos = [
    ...PROMOS.map((id) => itemById(id, catalog)),
    ...catalog.items.filter((i) => i.custom && i.photo).slice(0, 3),
  ].filter((i): i is MenuItem => !!i && !i.soldOut);
  const p = promos.length ? promos[promo % promos.length] : null;
  const clock = !now
    ? ''
    : new Date(now).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Kolkata',
      });

  return (
    <div className="board">
      <div className="top">
        <div className="logo" {...holdLogo}>
          Benne <i>14</i>
          <small>AUTHENTIC BANGALORE DOSA</small>
        </div>
        {stale && <span className="net">● reconnecting</span>}
        {sound !== null && (
          <span className={`snd ${sound ? 'on' : ''}`} data-testid="board-sound">
            <Speaker on={sound} />
            {sound ? 'Sound on' : 'Press OK on the remote for sound'}
          </span>
        )}
        <div className="clock">{clock}</div>
      </div>

      <section className={`ready t${tier}`} data-testid="board-ready" data-tier={tier}>
        <div className="zh">
          <span className="ic">
            <Bell />
          </span>
          <b>Ready</b>
          <span className="sub">Collect from the counter</span>
        </div>
        {hero ? (
          <div className="hero">
            {/* key on the token so the pop animation replays for every newly ready order */}
            <div
              className={`tkt pop ${heroParts ? 'part' : ''}`}
              key={`${hero.id}:${heroParts && heroParts.given < heroParts.total ? heroParts.given : 'all'}`}
              data-testid="board-hero"
            >
              {heroParts && <div className="tag">Part ready</div>}
              {hero.test && <TestStamp />}
              <div className="num">{hero.token}</div>
              <div className="perf" />
              <div className="nm">{hero.customerName ?? (hero.type === 'dine_in' ? 'Table order' : 'Takeaway')}</div>
            </div>
            <div className="callout">
              {heroParts ? (
                <>
                  {hero.customerName ? (
                    <>
                      <b>{hero.customerName}</b>, part
                    </>
                  ) : (
                    'Part'
                  )}{' '}
                  of your order is <b>ready</b>
                  <div className="lines" data-testid="board-hero-lines">
                    {heroLines(heroParts, tier >= 2 ? 4 : 5).map((l, i) =>
                      'more' in l ? (
                        <div className="wait" key={i}>
                          <i />+{l.more} more
                        </div>
                      ) : l.ready ? (
                        <div key={i}>
                          <i>
                            <Tick />
                          </i>
                          <span>{partLabel(l)}</span>
                        </div>
                      ) : (
                        <div className="wait" key={i}>
                          <i />
                          <span>{partLabel(l)} · coming</span>
                        </div>
                      ),
                    )}
                  </div>
                </>
              ) : (
                <>
                  {hero.customerName ? (
                    <>
                      <b>{hero.customerName}</b>, your{' '}
                    </>
                  ) : (
                    'Your '
                  )}
                  order is <b>ready!</b>
                  <small>Please collect from the counter</small>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="calm">
            Fresh orders are being made.<small>Ready order numbers appear here. Keep an eye on the screen.</small>
          </div>
        )}
        <div className="more">
          {/* The same ticket as before (number, tear line with notches, name) at every size: only its scale changes. */}
          {shown.map((o) => {
            const pr = isPartReady(o) ? parts(o) : null;
            return (
              <div
                className={`tkt ${pr ? 'part' : ''}`}
                key={o.id}
                data-testid={`board-ready-${o.token}`}
                data-part={pr ? '1' : undefined}
              >
                {o.test && <TestStamp />}
                {pr ? (
                  // Part ready: the number, tear line and name keep to the left like a stub, and what
                  // can be collected has the full height of the ticket beside them.
                  <>
                    <div className="tag">Part ready</div>
                    <div className="stub">
                      <div className="num">{o.token}</div>
                      <div className="perf" />
                      <div className="nm">{o.customerName ?? (o.type === 'dine_in' ? 'Table order' : 'Takeaway')}</div>
                    </div>
                    <div className="side">
                      {/* the dishes themselves, ready ones first; a count on the smallest tickets */}
                      {sideLines(pr).map((l, i) =>
                        'more' in l ? (
                          <div className="rest" key={i}>
                            +{l.more} more
                          </div>
                        ) : (
                          <div className={`got ${l.ready ? '' : 'wait'}`} key={i}>
                            <i>{l.ready && <Tick />}</i>
                            <span>{partLabel(l)}</span>
                          </div>
                        ),
                      )}
                      <div className="count">
                        {pr.given} of {pr.total} ready
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="num">{o.token}</div>
                    <div className="perf" />
                    <div className="nm">{o.customerName ?? (o.type === 'dine_in' ? 'Table order' : 'Takeaway')}</div>
                  </>
                )}
              </div>
            );
          })}
          {rest.length > MINI_MAX && (
            <div className="tkt extra">
              <div className="num">+{rest.length - MINI_MAX + 1}</div>
              <div className="perf" />
              <div className="nm">more ready</div>
            </div>
          )}
        </div>
      </section>

      <section className="prep">
        <div className="zh">
          <span className="ic">
            <Flame />
          </span>
          <b>On the tawa</b>
        </div>
        <div className="grid" data-testid="board-prep">
          {prep.slice(0, prepShown).map((o) => {
            const m = minutesSince(o.paidAt ?? o.createdAt, now);
            const n = o.status === 'new' ? 1 : m >= 6 ? 3 : 2;
            return (
              <div className={`pc ${n === 3 ? 'soon' : ''}`} key={o.id} data-testid={`board-prep-${o.token}`}>
                <span className="num">{o.token}</span>
                {o.customerName && (
                  <b className="name" data-testid={`board-prep-name-${o.token}`}>
                    {o.customerName}
                  </b>
                )}
                <span className="dots">
                  {[0, 1, 2].map((i) => (
                    <i key={i} className={i < n ? 'f' : ''} />
                  ))}
                </span>
              </div>
            );
          })}
          {prep.length > prepShown && <div className="pc extra">+{prep.length - prepShown} more</div>}
        </div>
        <div className="done" data-testid="board-done">
          <span className="lbl">Collected</span>
          {done.length === 0 ? (
            <span className="none">Collected orders show here</span>
          ) : (
            done.slice(0, DONE_MAX).map((o) => (
              <span className={`dn ${o.auto ? 'auto' : ''}`} key={o.id} data-auto={o.auto ? '1' : undefined}>
                {o.token}
              </span>
            ))
          )}
        </div>
      </section>

      {p && (
        <div className="promo" key={p.id}>
          <img src={photoFor(p)} alt="" />
          <div>
            <div className="t">{p.name}</div>
            <div className="sub">{p.desc}</div>
          </div>
          <div className="p">
            <b>₹{p.price}</b>
          </div>
          <div className="dots">
            {promos.map((x) => (
              <i key={x.id} className={x.id === p.id ? 'on' : ''} />
            ))}
          </div>
        </div>
      )}
      {/* a test run's orders are on screen (owner app → Technical detail); a collected one is not */}
      {live?.some((o) => o.test && o.status !== 'handed_over') && (
        <div className="testbar" data-testid="board-testbar">
          Test run<small>Orders marked T are tests, not customer orders.</small>
        </div>
      )}
    </div>
  );
}
