'use client';
// Closing: the nightly checklist (lib/closing.ts, docs/closing.md), opened from Today or from the
// notification near closing time. The same lines every night; tap to tick, swipe left to delete,
// press and hold to move; two lines the app ticks by itself. Shared by every phone: it asks every
// 10 seconds while open and after each change. A change shows at once and is taken back if it
// does not save. The owner app's one dark page: app/admin/closing.css.
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { admin, ApiError, usePoll, type ClosingChange, type MoneyReport } from '@/lib/client';
import { AUTO_COSTS, clock, counted, GROUP_NAME, GROUPS, type ClosingView, type Group } from '@/lib/closing';
import { istDay } from '@/lib/orders';
import { Lift, type Order } from './closingLift';
import { AddLine, Confetti, DeleteSheet, WhoSheet } from './ClosingParts';
import { AutoRow, LineRow, type Lifted } from './ClosingRow';
import { MoneyAdd } from './MoneyAdd';
import { dayLabel, hourLabel, type Ctx } from './shared';

const BUYER_KEY = 'benne14.buyer'; // the name this phone uses in Money: the same person ticks
const PARTY_KEY = 'benne14.closingParty'; // the night the paper last fell on this phone
const NO_NET = 'Not saved: no internet.';
const kept = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const keep = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    // a phone that keeps nothing asks again next time
  }
};

export function Closing(p: Ctx & { back: () => void }) {
  const { pin, onAuthError } = p;
  const [v, setV] = useState<ClosingView | null>(null);
  const [err, setErr] = useState<string | null>(null); // could not load
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null); // the line swiped open
  const [leaving, setLeaving] = useState<string | null>(null);
  const [pop, setPop] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ who: string } | { del: string } | null>(null);
  const [adding, setAdding] = useState<Group | null>(null);
  const [addErr, setAddErr] = useState<string | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [money, setMoney] = useState<MoneyReport | null>(null);
  const [moneyBusy, setMoneyBusy] = useState(false);
  const [party, setParty] = useState(false);
  const root = useRef<HTMLElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const lift = useRef<Lift | null>(null);
  const viewRef = useRef(v);
  viewRef.current = v;
  // A read that began before the latest change here (or while one is saving, or a line is lifted)
  // would put the old picture back on screen: it is dropped.
  const changedAt = useRef(0);
  const saving = useRef(0);

  const load = useCallback(async () => {
    const started = Date.now();
    try {
      const r = await admin.closing(pin);
      if (started < changedAt.current || saving.current > 0 || lift.current) return;
      setV(r);
      setErr(null);
    } catch (e) {
      onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Could not load. Check the internet.');
      return false;
    }
  }, [pin, onAuthError]);
  const refresh = usePoll(load, 10_000);

  // the page's colour in the phone's own bar, while this page is open
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const was = meta?.content;
    if (meta) meta.content = '#14120f';
    return () => {
      if (meta && was) meta.content = was;
    };
  }, []);
  useEffect(() => () => lift.current?.destroy(), []);

  // The paper falls once a night on each phone: the first time it sees the list complete.
  const n = v?.night;
  const complete = !!n && n.total > 0 && n.done === n.total;
  useEffect(() => {
    if (complete && n && kept(PARTY_KEY) !== n.day) {
      keep(PARTY_KEY, n.day);
      setParty(true);
    }
  }, [complete, n]);

  // One change: shown at once (`now`), sent, and the server's list shown when it answers. If it
  // does not save, the list goes back to how it was and says so.
  const change = async (
    b: ClosingChange,
    now?: (x: ClosingView) => ClosingView,
    sync = false,
    said: (e: string) => void = setUnsaved, // where a refusal is shown
  ) => {
    const before = viewRef.current;
    changedAt.current = Date.now();
    const mine = changedAt.current;
    if (now && before) {
      const next = now(before);
      if (sync) flushSync(() => setV(next));
      else setV(next);
    }
    saving.current++;
    try {
      const r = await admin.closingChange(pin, b);
      saving.current--;
      if (saving.current === 0) setV(r);
      setUnsaved(null);
      return true;
    } catch (e) {
      saving.current--;
      onAuthError(e);
      if (mine === changedAt.current && before) setV(before);
      // the server's own words for a refusal (a name already there, the database update); else the internet
      said(e instanceof ApiError && (e.status < 500 || e.status === 503) ? e.message : NO_NET);
      changedAt.current = 0;
      refresh();
      return false;
    }
  };
  const night = (f: (x: ClosingView['night']) => ClosingView['night']) => (x: ClosingView) => ({
    ...x,
    night: counted(f(x.night)),
  });

  const tickAs = (id: string, by: string) => {
    setPop(id);
    navigator.vibrate?.(6);
    const at = new Date().toISOString();
    change(
      { tick: id, by },
      night((x) => ({ ...x, lines: x.lines.map((l) => (l.id === id ? { ...l, done: true, by, at } : l)) })),
    );
  };
  const tick = (id: string) => {
    const l = n?.lines.find((x) => x.id === id);
    if (!l) return;
    setOpen(null);
    if (l.done) {
      setPop(null);
      change(
        { untick: id },
        night((x) => ({
          ...x,
          lines: x.lines.map((y) => (y.id === id ? { ...y, done: false, by: null, at: null } : y)),
        })),
      );
      return;
    }
    const by = kept(BUYER_KEY);
    if (by) tickAs(id, by);
    else setAsk({ who: id });
  };
  const remove = (id: string) => {
    setAsk(null);
    setOpen(null);
    setLeaving(id);
    setTimeout(() => {
      setLeaving(null);
      change({ hide: id }, (x) => {
        const l = x.night.lines.find((y) => y.id === id);
        return {
          ...x,
          night: counted({ ...x.night, lines: x.night.lines.filter((y) => y.id !== id) }),
          deleted: l && l.grp !== 'auto' ? [...x.deleted, { id, name: l.name, grp: l.grp, pos: 0 }] : x.deleted,
        };
      });
    }, 230);
  };
  const reorder = (o: Order | null) => {
    lift.current = null;
    if (!o) return;
    const pos = new Map(o.flatMap((g) => g.ids.map((id, i) => [id, { grp: g.grp, i }] as const)));
    change(
      { order: o },
      night((x) => {
        const auto = x.lines.filter((l) => l.grp === 'auto');
        const mine = x.lines
          .filter((l) => l.grp !== 'auto')
          .map((l) => ({ ...l, grp: pos.get(l.id)?.grp ?? l.grp }))
          .sort(
            (a, b) =>
              GROUPS.indexOf(a.grp as Group) - GROUPS.indexOf(b.grp as Group) ||
              (pos.get(a.id)?.i ?? 0) - (pos.get(b.id)?.i ?? 0),
          );
        return { ...x, lines: [...auto, ...mine] };
      }),
      true,
    );
  };
  const startLift = (id: string, y: number): Lifted | null => {
    if (!root.current || !layer.current || lift.current) return null;
    setOpen(null);
    const l = new Lift(root.current, layer.current, id, y);
    lift.current = l;
    return { move: (cy) => l.move(cy), drop: () => l.drop(reorder) };
  };
  const addCosts = async () => {
    if (!n) return;
    setMoneyBusy(true);
    try {
      setMoney(await admin.money(pin, n.day, n.day));
    } catch (e) {
      onAuthError(e);
      setUnsaved(e instanceof ApiError ? e.message : 'Could not open Money: no internet.');
    }
    setMoneyBusy(false);
  };

  const lines = n?.lines ?? [];
  const taken = (name: string) =>
    [...lines, ...(v?.deleted ?? [])].some((l) => l.name.toLowerCase() === name.toLowerCase());
  const ask_ = ask && 'del' in ask ? lines.find((l) => l.id === ask.del) : null;
  return (
    <>
      <section className="ck" ref={root} data-testid="closing">
        <header className="ck-top">
          <button className="ck-back" onClick={p.back} aria-label="Back to Today" data-testid="closing-back">
            <svg width="11" height="19" viewBox="0 0 11 19" aria-hidden="true">
              <path
                d="M9.5 1.5l-8 8 8 8"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <h1>Closing</h1>
        </header>

        {n && (
          <>
            <div className="ck-hero">
              <b data-testid="closing-done">{n.done}</b>
              <div>
                <strong data-testid="closing-of">of {n.total} done</strong>
                {dayLabel(n.day).replace(',', '')} ·{' '}
                {complete && n.finishedAt ? `finished ${clock(n.finishedAt)}` : `closes ${hourLabel(n.closesAt)}`}
              </div>
            </div>
            <div className="ck-bar" aria-hidden="true">
              {lines.map((l, i) => (
                <i key={l.id} className={i < n.done ? 'on' : ''} />
              ))}
            </div>
          </>
        )}
        {complete && (
          <div className="ck-all" data-testid="closing-all-done">
            All done. Good night.
          </div>
        )}
        {!n && <p className="ck-foot">{err ?? 'Loading…'}</p>}
        {v && !v.ready && (
          <div className="ck-note" data-testid="closing-not-ready">
            Closing needs a one-time database update (0027_closing).
          </div>
        )}
        {unsaved && (
          <div className="ck-note bad" role="alert" data-testid="closing-unsaved">
            {unsaved}
          </div>
        )}

        {n && (
          <>
            <h2>The app checks these</h2>
            <div className="ck-card">
              {lines
                .filter((l) => l.grp === 'auto')
                .map((l) => (
                  <AutoRow key={l.id} l={l} add={l.id === AUTO_COSTS ? addCosts : undefined} busy={moneyBusy} />
                ))}
            </div>
            {GROUPS.map((g) => (
              <div key={g}>
                <h2>{GROUP_NAME[g]}</h2>
                <div className="ck-card" data-grp={g} data-testid={`closing-${g}`}>
                  {lines
                    .filter((l) => l.grp === g)
                    .map((l) => (
                      <LineRow
                        key={l.id}
                        l={l}
                        pop={pop === l.id}
                        open={open === l.id}
                        leaving={leaving === l.id}
                        setOpen={(on) => setOpen(on ? l.id : (o) => (o === l.id ? null : o))}
                        tick={() => tick(l.id)}
                        askDelete={() => setAsk({ del: l.id })}
                        lift={(y) => startLift(l.id, y)}
                      />
                    ))}
                  <AddLine
                    grp={g}
                    on={adding === g}
                    setOn={(on) => {
                      setAdding(on ? g : null);
                      setAddErr(null);
                    }}
                    taken={taken}
                    error={setAddErr}
                    add={(name) => change({ line: { name, grp: g } }, undefined, false, setAddErr)}
                  />
                </div>
                {adding === g && (
                  <p className={`ck-foot ${addErr ? 'bad' : ''}`} data-testid={`closing-add-note-${g}`}>
                    {addErr ?? 'Added lines stay on the list every night.'}
                  </p>
                )}
              </div>
            ))}
            <p className="ck-foot">
              The same list every night. If anything is still open half an hour after closing, your phones are told
              which lines. Tap a line to tick it, swipe it left to delete it, press and hold to move it.
            </p>
            {v.deleted.length > 0 && (
              <>
                <button className="ck-quiet" onClick={() => setShowDeleted((s) => !s)} data-testid="closing-deleted">
                  Deleted lines
                </button>
                {showDeleted && (
                  <div className="ck-card">
                    {v.deleted.map((l) => (
                      <div className="ck-sw" key={l.id}>
                        <div className="ck-row auto">
                          <span className="ck-t">
                            {l.name}
                            <small>{GROUP_NAME[l.grp]}</small>
                          </span>
                          <button
                            className="ck-pill"
                            onClick={() => change({ hide: l.id, on: false })}
                            data-testid={`closing-put-back-${l.id}`}
                          >
                            Put back
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
        <div className="ck-float" ref={layer} />
        {party && <Confetti done={() => setParty(false)} />}
        {ask && 'who' in ask && (
          <WhoSheet
            names={v?.names ?? []}
            close={() => setAsk(null)}
            pick={(name) => {
              keep(BUYER_KEY, name);
              setAsk(null);
              tickAs(ask.who, name);
            }}
          />
        )}
        {ask_ && (
          <DeleteSheet
            name={ask_.name}
            yes={() => remove(ask_.id)}
            close={() => {
              setAsk(null);
              setOpen(null);
            }}
          />
        )}
      </section>
      {money && n && (
        <MoneyAdd
          {...p}
          tiles={money.tiles}
          hidden={money.hiddenItems ?? []}
          buyers={money.buyers}
          usual={money.usual ?? []}
          repeat={money.repeat ?? null}
          today={istDay()}
          day={n.day}
          close={() => setMoney(null)}
          saved={() => {
            setMoney(null);
            refresh();
          }}
        />
      )}
    </>
  );
}
