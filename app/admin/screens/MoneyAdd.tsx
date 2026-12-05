'use client';
// "What did you buy?": one sheet. The day on top; an everyday amount typed into its row; or a bill
// on a paper slip, a row per item, filled in from last time and changed in place; a name nobody
// has used made into an item as it is saved; the last big bill repeated. Several things are one
// purchase, saved together. Also corrects a saved purchase (`editing`) and changes the list of
// things itself. This file holds the state and the saving; MoneyPick and MoneySlip draw it.
import { useRef, useState } from 'react';
import { admin, ApiError, newKey } from '@/lib/client';
import { MAX_LINES, unitsFor, type PaidWith, type SpendItem, type Tile, type Trip } from '@/lib/money';
import { similarTo, type Usual } from '@/lib/money-add';
import {
  Arrange,
  asTile,
  billOf,
  BUYER_KEY,
  ItemBody,
  lastChoice,
  NEW,
  newTile,
  PAID_KEY,
  repeatRows,
  rowFor,
  rowsOf,
  same,
  type ItemDraft,
  type Row,
} from './MoneyAddParts';
import { MoneyDay } from './MoneyDay';
import { MoneyPick } from './MoneyPick';
import { Go, MoneySlip } from './MoneySlip';
import { inr, type Ctx } from './shared';
import { Grab } from './Grab';

export function MoneyAdd(
  p: Ctx & {
    tiles: Tile[];
    hidden: SpendItem[]; // items taken off the list, to put back
    buyers: string[];
    usual: Usual[]; // the rows bought most days
    repeat: Trip | null; // the last big bill, to repeat
    today: string;
    day: string;
    editing?: Trip | null; // a saved purchase to correct
    close: () => void;
    saved: (what: { day: string; total: number; label: string }) => void;
  },
) {
  const ed = p.editing ?? null;
  const [tiles, setTiles] = useState(p.tiles);
  const [hidden, setHidden] = useState(p.hidden);
  const [rows, setRowsNow] = useState<Row[]>(() => rowsOf(ed, p.tiles));
  const [focus, setFocus] = useState<{ i: number; n: number; qty?: boolean } | null>(null);
  // who paid how: from the purchase corrected, or chosen by hand; until then worked out below
  const [chosen, setChosen] = useState<{ paid: PaidWith; buyer: string | null } | null>(
    ed ? { paid: ed.paidWith, buyer: ed.buyer } : null,
  );
  const [phone] = useState(lastChoice);
  const [day, setDay] = useState(ed?.day ?? p.day);
  const [find, setFind] = useState('');
  const [newAmount, setNewAmount] = useState(0);
  const [draft, setDraft] = useState<ItemDraft | null>(null); // an item being changed
  const [arranging, setArranging] = useState(false); // tapping a tile changes it instead of buying it
  const [ask, setAsk] = useState(false); // "rows still have last time's figures"
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The purchase's key. A retry of exactly what was sent keeps it (a lost reply is not saved twice);
  // anything changed after a failed save is a new purchase with a new key.
  const key = useRef(newKey().toLowerCase());
  const sent = useRef<string | null>(null);
  const tried = useRef<string[]>([]); // keys sent before from this sheet: a changed retry replaces them
  const made = useRef(new Map<string, SpendItem>()); // new names already made into items: never twice

  const setRows = (next: Row[]) => {
    setRowsNow(next);
    setAsk(false);
  };
  const confirm = (i: number) => {
    setRowsNow((cur) => cur.map((x, n) => (n === i ? { ...x, fresh: true } : x)));
    setAsk(false);
  };
  // the amount typed for a new name stays with it while the name is only extended or corrected at
  // its end; another name starts without one
  const typeName = (v: string) => {
    const a = v.trim().toLowerCase();
    const b = find.trim().toLowerCase();
    if (!a || !(a.startsWith(b) || b.startsWith(a))) setNewAmount(0);
    setFind(v);
  };
  const onSlip = new Set(rows.map((r) => r.tile.id));
  const usual = p.usual.flatMap((u) => tiles.filter((t) => t.id === u.tile.id));
  const usualIds = new Set(usual.map((t) => t.id));
  const q = find.trim();
  // the opening layout holds while all there is are amounts typed into the everyday rows (no name typed, which
  // hides them; no unit, whose quantity box is on the slip): all that Save saves is on screen
  const slip = rows.length > 0 && (!!ed || !!q || !rows.every((r) => usualIds.has(r.tile.id) && r.fresh && !r.unit));
  const isNew = !!q && ![...tiles, ...hidden].some((t) => same(t.name, q)) && !rows.some((r) => same(r.tile.name, q));
  const pending: Row | null = isNew && newAmount > 0 ? { ...rowFor(newTile(q)), amount: newAmount } : null;
  const all = billOf(rows, pending);
  const total = all.reduce((a, l) => a + l.amount, 0);
  const grey = all.filter((r) => !r.fresh).length;
  const ready = all.length > 0 && all.every((r) => r.amount > 0 && (!r.unit || (r.qty ?? 0) > 0));
  const auto =
    all.length === 1 && all[0].tile.last ? { paid: all[0].tile.last.paidWith, buyer: all[0].tile.last.buyer } : phone;
  const { paid, buyer } = chosen ?? auto;

  // a row added at the end of the slip, its rupee box given the cursor; a new name typed with an
  // amount goes on first, so it is not lost (unless what is added is a name it may be a slip for)
  const add = (more: Row[], instead = false) => {
    const base = pending && !instead ? [...rows, pending] : rows;
    const next = [...base, ...more.filter((r) => !base.some((b) => b.tile.id === r.tile.id))].slice(0, MAX_LINES);
    setRows(next);
    setFind('');
    setNewAmount(0);
    if (more.length === 1) setFocus({ i: next.length - 1, n: Date.now() });
  };
  const setUsual = (t: Tile, amount: number) => {
    const i = rows.findIndex((r) => r.tile.id === t.id);
    if (i < 0) {
      if (amount) setRows([...rows, { tile: t, qty: null, unit: null, amount, fresh: true }]);
      return;
    }
    setRows(
      amount ? rows.map((r, n) => (n === i ? { ...r, amount, fresh: true } : r)) : rows.filter((_, n) => n !== i),
    );
  };
  const repeat = () => {
    if (!p.repeat) return;
    add(repeatRows(p.repeat, tiles, hidden));
  };

  const call = async <T,>(b: Parameters<typeof admin.moneyChange>[1], what = 'Not saved: no internet.') => {
    setBusy(true);
    setErr(null);
    try {
      const r = await admin.moneyChange<T>(p.pin, b);
      setBusy(false);
      return r ?? ({} as T);
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : what);
      setBusy(false);
      return null;
    }
  };
  const save = async (all: Row[]) => {
    if (!all.length || busy) return;
    const trip = {
      day,
      paidWith: paid,
      buyer,
      lines: all.map((l) => ({ itemId: l.tile.id, qty: l.qty, unit: l.unit, amount: l.amount })),
    };
    const sig = JSON.stringify(trip);
    if (sent.current !== null && sent.current !== sig) key.current = newKey().toLowerCase();
    sent.current = sig;
    if (!tried.current.includes(key.current)) tried.current.push(key.current);
    // anything this one takes the place of: the purchase being corrected, and earlier tries of this
    // one whose reply was lost (saved after all, or not: either way only this one stays)
    const replaces = [...(ed ? [ed.key] : []), ...tried.current.filter((k) => k !== key.current)].slice(-5);
    const ok = await call(
      { trip: { key: key.current, ...trip }, ...(replaces.length ? { replaces } : {}) },
      'Not saved: no internet. Try again.',
    );
    if (!ok) return;
    try {
      if (buyer) localStorage.setItem(BUYER_KEY, buyer);
      localStorage.setItem(PAID_KEY, paid);
    } catch {
      // a remembered name is only a convenience
    }
    p.saved({
      day,
      total: all.reduce((a, l) => a + l.amount, 0),
      label: all.length === 1 ? all[0].tile.name : `${all.length} items`,
    });
  };
  // A new name made into an item, once. Refused as there already (made by a try whose answer was lost),
  // the list is read again (Save off meanwhile) and that item used; one taken off the list is said.
  const itemFor = async (name: string, was: string) => {
    let item: SpendItem | null | undefined = made.current.get(was);
    if (item) return item;
    item = (await call<{ item: SpendItem }>({ item: { name, kind: 'food', unit: null } }))?.item;
    if (!item) {
      setBusy(true);
      const d = await admin.money(p.pin, p.today, p.today).catch(() => null);
      setBusy(false);
      const off = d?.hiddenItems?.find((t) => same(t.name, name));
      if (off) {
        setHidden((cur) => [...cur.filter((h) => h.id !== off.id), off]); // a name typed shows it, with Put back
        setErr(pending?.tile.id === was ? null : `${off.name} was taken off the list.`);
        return null;
      }
      item = d?.tiles.find((t) => same(t.name, name));
      if (item) setErr(null);
    }
    if (item) made.current.set(was, item);
    return item ?? null;
  };
  // New names are made into items first (food, just an amount), each once, then the bill is saved.
  const submit = async () => {
    if (!ready || busy) return;
    if (grey && !ask) return setAsk(true);
    setAsk(false);
    const lines: Row[] = [];
    for (const r of all) {
      if (!r.tile.id.startsWith(NEW)) {
        lines.push(r);
        continue;
      }
      const item = await itemFor(r.tile.name, r.tile.id);
      if (!item) return;
      lines.push({ ...r, tile: asTile(item) });
    }
    await save(lines);
  };
  // the item form, from a name on the slip or the arranged list
  const change = (t: Tile) =>
    setDraft(
      t.id.startsWith(NEW)
        ? { name: t.name, kind: 'food', unit: null, from: t.id }
        : { id: t.id, name: t.name, kind: t.kind, unit: t.unit },
    );
  const saveItem = async () => {
    if (!draft || busy) return;
    const old = draft.from ? made.current.get(draft.from) : undefined; // made already, by a save that failed
    const id = draft.id ?? old?.id;
    const r = await call<{ item: SpendItem }>({
      item: { ...(id ? { id } : {}), name: draft.name, kind: draft.kind!, unit: draft.unit ?? null },
    });
    if (!r) return;
    setDraft(null);
    const was = draft.from ?? r.item.id;
    const units = unitsFor(r.item.unit);
    const t: Tile = { ...(tiles.find((x) => x.id === r.item.id) ?? asTile(r.item)), ...r.item };
    setTiles((cur) => (cur.some((x) => x.id === t.id) ? cur.map((x) => (x.id === t.id ? t : x)) : [...cur, t]));
    // the rows of that item follow: a unit it no longer has becomes its first one, quantity to type
    const keep = (row: Row) => !!row.unit && units.includes(row.unit);
    const off = (row: Row) => units.length > 0 && !keep(row);
    const fit = (row: Row): Row => ({ ...row, tile: t, ...(keep(row) ? {} : { unit: units[0] ?? null, qty: null }) });
    // a new name still in the box (not yet on the slip) goes on it now, with its amount
    const fresh = fit({ tile: t, qty: null, unit: null, amount: newAmount, fresh: true });
    const there = rows.some((row) => row.tile.id === was) || !draft.from;
    setRowsNow((cur) => (there ? cur.map((row) => (row.tile.id === was ? fit(row) : row)) : [...cur, fresh]));
    const at = there ? rows.findIndex((row) => row.tile.id === was && off(row)) : units.length ? rows.length : -1;
    if (at >= 0) setFocus({ i: at, n: Date.now(), qty: true });
    if (!there) {
      setFind('');
      setNewAmount(0);
    }
  };
  const hide = async (id: string, on: boolean) => {
    if (!(await call({ hideItem: id, on }))) return;
    if (on) {
      const t = tiles.find((x) => x.id === id)!;
      setTiles((cur) => cur.filter((x) => x.id !== id));
      setHidden((cur) => [...cur, t]);
      setDraft(null);
    } else {
      const t = hidden.find((x) => x.id === id)!;
      setHidden((cur) => cur.filter((x) => x.id !== id));
      setTiles((cur) => [...cur, asTile(t)]);
    }
  };

  const picks = tiles.filter((t) => !onSlip.has(t.id) && (slip || !!q || !usualIds.has(t.id)));
  const similar = isNew
    ? similarTo(q, tiles).flatMap((s) => tiles.filter((t) => t.id === s.id && !onSlip.has(t.id)))
    : [];
  const n = all.length;
  const eyebrow = ed ? 'Correct a purchase' : null;
  const title = draft
    ? draft.id
      ? 'Change item'
      : 'New item'
    : arranging
      ? 'Your list'
      : slip
        ? `${n} ${n === 1 ? 'item' : 'items'}`
        : 'What did you buy?';
  const label = !n
    ? 'Nothing added yet'
    : `${ed ? 'Save the correction' : n === 1 ? `Save ${all[0].tile.name}` : 'Save bill'} · ${inr(total)}`;

  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet i-sheet mn-sheet" data-testid="money-sheet">
        <Grab close={p.close} />
        <div className="hd">
          <div>
            {eyebrow && <span className="eyebrow">{eyebrow}</span>}
            <div className="disp ttl">{title}</div>
          </div>
          <button className="mn-x" onClick={p.close} aria-label="Close">
            ×
          </button>
        </div>
        <MoneyDay pin={p.pin} onAuthError={p.onAuthError} day={day} setDay={setDay} today={p.today} />

        {draft ? (
          <ItemBody d={draft} set={setDraft} busy={busy} hide={(id) => hide(id, true)} />
        ) : (
          <div className={`mn-body ${arranging ? 'mn-last' : ''}`}>
            {arranging ? (
              <Arrange tiles={tiles} hidden={hidden} busy={busy} change={change} putBack={(id) => hide(id, false)} />
            ) : (
              <>
                {slip && (
                  <MoneySlip
                    rows={rows}
                    pending={pending}
                    confirm={confirm}
                    set={(i, r) => setRows(rows.map((x, n) => (n === i ? r : x)))}
                    remove={(i) => (setFocus(null), setRows(rows.filter((_, n) => n !== i)))}
                    rename={change}
                    focus={focus}
                    focused={() => setFocus(null)}
                  />
                )}
                {rows.length < MAX_LINES && (
                  <MoneyPick
                    slip={slip}
                    usual={slip || q ? [] : usual}
                    amountOf={(id) => rows.find((r) => r.tile.id === id)?.amount ?? 0}
                    setUsual={setUsual}
                    tiles={picks}
                    similar={similar}
                    find={find}
                    setFind={typeName}
                    offList={q ? (hidden.find((h) => same(h.name, q)) ?? null) : null}
                    putBack={(id) => hide(id, false)}
                    rename={change}
                    isNew={isNew}
                    newAmount={newAmount}
                    setNewAmount={setNewAmount}
                    pick={(t) => add([rowFor(t)])}
                    pickSimilar={(t) =>
                      // the amount typed is the owner's; a quantity from last time is not, so it stays grey
                      add(
                        [
                          newAmount
                            ? { ...rowFor(t), amount: newAmount, fresh: rowFor(t).fresh || !rowFor(t).qty }
                            : rowFor(t),
                        ],
                        true,
                      )
                    }
                    repeat={ed ? null : p.repeat}
                    onRepeat={repeat}
                  />
                )}
              </>
            )}
            {!q && (
              <button className="mn-arrange" onClick={() => setArranging(!arranging)} data-testid="mn-arrange">
                {arranging ? 'Done changing the list' : 'Rename or remove items'}
              </button>
            )}
          </div>
        )}

        {err && (
          <div className="err" data-testid="mn-err">
            {err}
          </div>
        )}
        <div className={`mn-foot ${draft ? '' : 'mn-go'}`}>
          {draft ? (
            <>
              <button className="btn o" onClick={() => setDraft(null)}>
                Back
              </button>
              <button
                className="btn y"
                disabled={busy || !draft.name.trim() || !draft.kind || draft.unit === undefined}
                onClick={saveItem}
                data-testid="mn-new-save"
              >
                {draft.id ? 'Save' : `Add ${draft.name.trim() || 'it'}`}
              </button>
            </>
          ) : arranging ? null : (
            <Go
              n={n}
              grey={ask ? grey : 0}
              label={label}
              can={ready && !busy}
              save={submit}
              check={() => setAsk(false)}
              paid={paid}
              buyer={buyer}
              buyers={p.buyers}
              choose={setChosen}
            />
          )}
        </div>
      </div>
    </>
  );
}
