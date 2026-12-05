'use client';
// "Add what you bought": tap the thing, say how much and what it cost, and who paid how. Several
// things bought on one trip are one purchase, saved together. Also corrects a saved purchase
// (`editing`) and changes the list of things itself. Plain taps and a number pad.
import { useRef, useState } from 'react';
import { admin, ApiError, newKey } from '@/lib/client';
import {
  KIND_NAME,
  SPEND_KINDS,
  qtyLabel,
  unitPrice,
  unitsFor,
  type PaidWith,
  type SpendItem,
  type SpendKind,
  type Tile,
  type Trip,
  type Unit,
} from '@/lib/money';
import { Bin, HowMuch, ItemForm, PaidBy, Per, qtyOk, type ItemDraft } from './MoneyAddParts';
import { MoneyDay } from './MoneyDay';
import { dayLabel, inr, type Ctx } from './shared';
import { Grab } from './Grab';

interface Line {
  tile: Tile;
  qty: number | null;
  unit: Unit | null;
  amount: number;
}
const BUYER_KEY = 'benne14.buyer'; // the last person who bought, picked again next time
const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });
const asTile = (i: SpendItem): Tile => ({ ...i, times: 0, last: null });

export function MoneyAdd(
  p: Ctx & {
    tiles: Tile[];
    hidden: SpendItem[]; // items taken off the list, to put back
    buyers: string[];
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
  const [step, setStep] = useState<'pick' | 'item' | 'trip'>(ed ? 'trip' : 'pick');
  const [lines, setLines] = useState<Line[]>(() =>
    (ed?.lines ?? []).map((l) => ({
      tile:
        p.tiles.find((t) => t.id === l.itemId) ?? asTile({ id: l.itemId, name: l.name, kind: l.kind, unit: l.unit }),
      qty: l.qty,
      unit: l.unit,
      amount: l.amount,
    })),
  );
  const [tile, setTile] = useState<Tile | null>(null);
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<Unit | null>(null);
  const [amount, setAmount] = useState('');
  const [paid, setPaid] = useState<PaidWith>(ed?.paidWith ?? 'upi');
  const [buyer, setBuyer] = useState<string | null>(() => {
    if (ed) return ed.buyer;
    try {
      return localStorage.getItem(BUYER_KEY);
    } catch {
      return null;
    }
  });
  const [day, setDay] = useState(ed?.day ?? p.day);
  const [find, setFind] = useState('');
  const [kind, setKind] = useState<SpendKind | null>(null);
  const [draft, setDraft] = useState<ItemDraft | null>(null); // a new item, or one being changed
  const [arranging, setArranging] = useState(false); // tapping a tile changes it instead of buying it
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The purchase's key. A retry of exactly what was sent keeps it (a lost reply is not saved twice);
  // anything changed after a failed save is a new purchase with a new key.
  const key = useRef(newKey().toLowerCase());
  const sent = useRef<string | null>(null);
  const tried = useRef<string[]>([]); // keys sent before from this sheet: a changed retry replaces them

  const open = (t: Tile) => {
    const units = unitsFor(t.unit);
    const u = t.last?.unit && units.includes(t.last.unit) ? t.last.unit : (units[0] ?? null);
    setTile(t);
    setUnit(u);
    setQty(String(t.last?.qty && t.last.unit === u ? t.last.qty : u === 'g' || u === 'ml' ? 500 : 1));
    setAmount('');
    setErr(null);
    setStep('item');
  };
  const rupees = /^\d{1,7}$/.test(amount) ? Number(amount) : 0;
  const current: Line | null =
    tile && rupees > 0 && (!unit || qtyOk(qty)) ? { tile, qty: unit ? Number(qty) : null, unit, amount: rupees } : null;
  const total = lines.reduce((a, l) => a + l.amount, 0);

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
  const save = async (all: Line[]) => {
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
    } catch {
      // a remembered name is only a convenience
    }
    p.saved({
      day,
      total: all.reduce((a, l) => a + l.amount, 0),
      label: all.length === 1 ? all[0].tile.name : `${all.length} items`,
    });
  };
  const saveItem = async () => {
    if (!draft || busy) return;
    const r = await call<{ item: SpendItem }>({
      item: { ...(draft.id ? { id: draft.id } : {}), name: draft.name, kind: draft.kind!, unit: draft.unit ?? null },
    });
    if (!r) return;
    setDraft(null);
    setFind('');
    if (draft.id) {
      setTiles((cur) => cur.map((t) => (t.id === r.item.id ? { ...t, ...r.item } : t)));
      return;
    }
    const t = asTile(r.item);
    setTiles((cur) => [...cur, t]);
    open(t);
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

  const shown = tiles.filter(
    (t) => (!kind || t.kind === kind) && (!find.trim() || t.name.toLowerCase().includes(find.trim().toLowerCase())),
  );
  const by = { paid, setPaid, buyer, setBuyer, buyers: p.buyers };
  const title =
    step === 'pick'
      ? draft
        ? draft.id
          ? 'Change item'
          : 'New item'
        : arranging
          ? 'Your list'
          : 'What was it?'
      : step === 'item'
        ? tile!.name
        : `${lines.length} ${lines.length === 1 ? 'item' : 'items'}`;

  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet i-sheet mn-sheet" data-testid="money-sheet">
        <Grab close={p.close} />
        <div className="hd">
          <div>
            <span className="eyebrow">
              {ed ? 'Correct a purchase' : step === 'trip' ? `Shopping trip · ${short(day)}` : 'Add what you bought'}
            </span>
            <div className="disp ttl">{title}</div>
          </div>
          <button className="mn-x" onClick={p.close} aria-label="Close">
            ×
          </button>
        </div>
        <MoneyDay pin={p.pin} onAuthError={p.onAuthError} day={day} setDay={setDay} today={p.today} />

        {step === 'pick' && !draft && (
          <div className="mn-body">
            {arranging ? (
              <div className="was">
                Tap an item to rename it or take it off the list. Past purchases keep their name.
              </div>
            ) : (
              <input
                className="in mn-find"
                placeholder="Search or add an item"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                aria-label="Search items"
                data-testid="mn-find"
              />
            )}
            <div className="mn-kinds">
              <button className={!kind ? 'on' : ''} onClick={() => setKind(null)}>
                All
              </button>
              {SPEND_KINDS.map((k) => (
                <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(kind === k ? null : k)}>
                  {KIND_NAME[k]}
                </button>
              ))}
            </div>
            <div className={`mn-tiles ${arranging ? 'arranging' : ''}`}>
              {shown.map((t) => (
                <button
                  key={t.id}
                  className="mn-tile"
                  onClick={() =>
                    arranging ? setDraft({ id: t.id, name: t.name, kind: t.kind, unit: t.unit }) : open(t)
                  }
                  data-testid={`mn-tile-${t.id}`}
                >
                  <b>{t.name}</b>
                  <small>
                    {arranging
                      ? `${KIND_NAME[t.kind]} · ${t.unit ?? 'an amount'}`
                      : t.last
                        ? `${t.last.per ? `${inr(t.last.per.price)} a ${t.last.per.unit}` : `${inr(t.last.amount)} last time`} · ${short(t.last.day)}`
                        : 'Not bought yet'}
                  </small>
                </button>
              ))}
              {!arranging && (
                <button
                  className="mn-tile new"
                  onClick={() => setDraft({ name: find.trim(), kind, unit: undefined })}
                  data-testid="mn-something-else"
                >
                  <b>+ {find.trim() ? `Add “${find.trim()}”` : 'Something else'}</b>
                </button>
              )}
            </div>
            {arranging && hidden.length > 0 && (
              <div className="mn-off" data-testid="mn-hidden">
                <div className="mn-grp">Taken off the list</div>
                {hidden.map((h) => (
                  <div key={h.id}>
                    <span>{h.name}</span>
                    <button className="link" disabled={busy} onClick={() => hide(h.id, false)}>
                      Put back
                    </button>
                  </div>
                ))}
              </div>
            )}
            {!find.trim() && (
              <button className="mn-arrange" onClick={() => setArranging(!arranging)} data-testid="mn-arrange">
                {arranging ? 'Done changing the list' : 'Rename or remove items'}
              </button>
            )}
          </div>
        )}

        {step === 'pick' && draft && (
          <div className="mn-body">
            <ItemForm d={draft} set={setDraft} />
            {draft.id && (
              <div className="mn-danger">
                <Bin
                  label="Take off the list"
                  sure={`Yes, take ${draft.name || 'it'} off`}
                  disabled={busy}
                  onConfirm={() => hide(draft.id!, true)}
                  testid="mn-item-hide"
                />
              </div>
            )}
          </div>
        )}

        {step === 'item' && tile && (
          <div className="mn-body">
            {unit && <HowMuch tile={tile} unit={unit} setUnit={setUnit} qty={qty} setQty={setQty} />}
            <div className="field">
              <label htmlFor="mn-amount">Paid</label>
              <div className="mn-amt">
                <i>₹</i>
                <input
                  id="mn-amount"
                  autoFocus
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  value={amount ? Number(amount).toLocaleString('en-IN') : ''}
                  onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7))}
                  data-testid="mn-amount"
                />
              </div>
              <Per line={current} tile={tile} />
            </div>
            {lines.length === 0 && <PaidBy {...by} />}
          </div>
        )}

        {step === 'trip' && (
          <div className="mn-body">
            <div className="mn-tripslip">
              {lines.map((l, i) => (
                <div className="mn-tl" key={i}>
                  <div>
                    {l.tile.name}
                    <small>
                      {l.qty && l.unit ? qtyLabel(l.qty, l.unit) : KIND_NAME[l.tile.kind]}
                      {unitPrice(l) ? ` · ${inr(unitPrice(l)!.price)} a ${unitPrice(l)!.unit}` : ''}
                    </small>
                  </div>
                  <b>{inr(l.amount)}</b>
                  <button
                    className="mn-x sm"
                    aria-label={`Take out ${l.tile.name}`}
                    onClick={() => {
                      const next = lines.filter((_, n) => n !== i);
                      setLines(next);
                      if (!next.length) setStep('pick');
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="mn-tot">
                <span>Total</span>
                <b data-testid="mn-trip-total">{inr(total)}</b>
              </div>
            </div>
            <button className="mn-more" onClick={() => setStep('pick')} data-testid="mn-add-more">
              + Add another item
            </button>
            <PaidBy {...by} />
          </div>
        )}

        {err && (
          <div className="err" data-testid="mn-err">
            {err}
          </div>
        )}
        <div className="mn-foot">
          {step === 'pick' && draft && (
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
          )}
          {step === 'pick' && !draft && lines.length > 0 && (
            <button className="btn y" onClick={() => setStep('trip')} data-testid="mn-review">
              {lines.length} {lines.length === 1 ? 'item' : 'items'} · {inr(total)} · Review and save
            </button>
          )}
          {step === 'item' && (
            <>
              <button
                className="btn o"
                disabled={!current}
                onClick={() => {
                  setLines([...lines, current!]);
                  setStep(lines.length ? 'trip' : 'pick');
                }}
                data-testid="mn-another"
              >
                {lines.length ? 'Add to the trip' : 'Add another item'}
              </button>
              <button
                className="btn y"
                disabled={!current || busy}
                onClick={() => save([...lines, current!])}
                data-testid="mn-save"
              >
                Save {inr(total + rupees)}
              </button>
            </>
          )}
          {step === 'trip' && (
            <button className="btn y" disabled={busy} onClick={() => save(lines)} data-testid="mn-save-trip">
              {ed ? 'Save the correction' : 'Save trip'} · {inr(total)}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
