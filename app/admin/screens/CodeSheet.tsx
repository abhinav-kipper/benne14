'use client';
// Offers: the sheet that makes or edits one discount code. Moved out of Offers.tsx.
import { useState } from 'react';
import { admin, ApiError } from '@/lib/client';
import type { DiscountCode } from '@/lib/discounts';
import type { Ctx } from './shared';
import { Grab } from './Grab';

// `start` fills in a new code (the thank-you sheet's suggestion); `saved` hears the code's name.
export function CodeSheet(
  p: Ctx & {
    code: DiscountCode | null;
    start?: Partial<DiscountCode>;
    close: () => void;
    saved: (said?: string, code?: string) => void;
  },
) {
  const c = p.code;
  const d = c ?? p.start ?? {};
  const [code, setCode] = useState(d.code ?? '');
  const [kind, setKind] = useState<DiscountCode['kind']>(d.kind ?? 'percent');
  const [value, setValue] = useState(d.value ? String(d.value) : '');
  const [minOrder, setMinOrder] = useState(d.minOrder ? String(d.minOrder) : '');
  const [maxDiscount, setMaxDiscount] = useState(d.maxDiscount ? String(d.maxDiscount) : '');
  const [expiresOn, setExpiresOn] = useState(d.expiresOn ?? '');
  const [auto, setAuto] = useState(d.auto ?? false); // the open offer: shown on the kiosk, applied by itself
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false); // delete asks once more
  const remove = async () => {
    if (!c) return;
    setBusy(true);
    setErr(null);
    try {
      await admin.deleteCode(p.pin, c.code);
      p.saved();
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not deleted: no internet.');
      setBusy(false);
    }
  };
  const digits = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(e.target.value.replace(/[^\d]/g, '').slice(0, 6));
  const num = (v: string) => (v === '' ? null : Number(v));
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await admin.saveCode(p.pin, {
        code,
        kind,
        value: Number(value),
        minOrder: num(minOrder),
        maxDiscount: kind === 'percent' ? num(maxDiscount) : null,
        expiresOn: expiresOn || null,
        active: c?.active ?? true,
        auto,
      });
      // only one code is on the kiosk by itself: say so when this one took another's place
      p.saved(r.tookFrom ? `${code} is now the offer on the kiosk. It was taken off ${r.tookFrom}.` : undefined, code);
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet.');
      setBusy(false);
    }
  };
  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet i-sheet" data-testid="code-sheet">
        <Grab close={p.close} />
        <div className="hd">
          <div>
            <span className="eyebrow">{c ? 'Edit code' : 'New code'}</span>
            <div className="disp ttl">{code || 'Discount code'}</div>
          </div>
        </div>
        <div className="field">
          <label htmlFor="dc-code">Code customers type</label>
          <input
            id="dc-code"
            className="in"
            value={code}
            disabled={!!c}
            placeholder="WELCOME10"
            autoCapitalize="characters"
            onChange={(e) =>
              setCode(
                e.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '')
                  .slice(0, 16),
              )
            }
            data-testid="dc-code"
          />
          <div className="was">
            {c
              ? 'The code itself can’t be changed. Delete it or switch it off, and make a new one.'
              : '3 to 16 letters and digits.'}
          </div>
        </div>
        <div className="field">
          <label>It takes off</label>
          <div className="range inset">
            <button
              className={kind === 'percent' ? 'on' : ''}
              onClick={() => setKind('percent')}
              data-testid="dc-percent"
            >
              Percent
            </button>
            <button className={kind === 'flat' ? 'on' : ''} onClick={() => setKind('flat')} data-testid="dc-flat">
              Rupees
            </button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="dc-value">{kind === 'percent' ? 'Percent off' : 'Rupees off'}</label>
          <div className="money">
            <span>{kind === 'percent' ? '%' : '₹'}</span>
            <input
              id="dc-value"
              className="in"
              inputMode="numeric"
              value={value}
              onChange={digits(setValue)}
              data-testid="dc-value"
            />
          </div>
          <div className="was">Taken off the item total, before GST.</div>
        </div>
        <div className="field">
          <label htmlFor="dc-min">Minimum order, dishes before GST{kind === 'flat' ? '' : ' (optional)'}</label>
          <div className="money">
            <span>₹</span>
            <input
              id="dc-min"
              className="in"
              inputMode="numeric"
              value={minOrder}
              onChange={digits(setMinOrder)}
              data-testid="dc-min"
            />
          </div>
        </div>
        {kind === 'percent' && (
          <div className="field">
            <label htmlFor="dc-max">Most it can take off (optional)</label>
            <div className="money">
              <span>₹</span>
              <input
                id="dc-max"
                className="in"
                inputMode="numeric"
                value={maxDiscount}
                onChange={digits(setMaxDiscount)}
                data-testid="dc-max"
              />
            </div>
          </div>
        )}
        <div className="field">
          <label htmlFor="dc-exp">Last day it works (optional)</label>
          <input
            id="dc-exp"
            className="in"
            type="date"
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
            data-testid="dc-exp"
          />
        </div>
        <div className="orow">
          <div>
            <b>Show on the kiosk and apply by itself</b>
            <small>
              Customers see how much more to add, and it comes off without typing the code. Only one code at a time.
            </small>
          </div>
          <button
            className={`sw ${auto ? '' : 'off'}`}
            role="switch"
            aria-checked={auto}
            aria-label="Show on the kiosk and apply by itself"
            onClick={() => setAuto(!auto)}
            data-testid="dc-auto"
          >
            <span className="swlbl">{auto ? 'On' : 'Off'}</span>
          </button>
        </div>
        {err && <div className="err">{err}</div>}
        <div className="actions">
          <button className="btn y" onClick={save} disabled={busy || !code || !value} data-testid="dc-save">
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button className="btn o" onClick={p.close}>
            Cancel
          </button>
          {c && (
            <button
              className="btn r"
              disabled={busy}
              onClick={() => (sure ? remove() : setSure(true))}
              data-testid="dc-delete"
            >
              {sure ? `Yes, delete ${c.code}` : 'Delete this code'}
            </button>
          )}
        </div>
        {c && (
          <div className="was">
            Deleting removes the code from this list for good. Orders that already used it keep their discount.
          </div>
        )}
      </div>
    </>
  );
}
