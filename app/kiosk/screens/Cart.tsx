'use client';
// The order so far, the bill (with a discount code if the owner allows them), the name to call, an
// optional phone number for offers, and dine in or takeaway.
import { useMemo, useState } from 'react';
import { useCatalog } from '@/components/Catalog';
import { ApiError } from '@/lib/client';
import { cleanPhone, describeCode, discountFor, type DiscountRule, type KioskAsks } from '@/lib/discounts';
import { itemById } from '@/lib/menu';
import type { OrderType } from '@/lib/orders';
import { itemTotal, packagingOf, type PricedLine, type priceOrder } from '@/lib/pricing';
import { offerWords } from '@/lib/offer';
import { ROW, suggestFor, topUpFor } from '@/lib/suggest';
import { BackChevron, BagIcon, Chevron, DineIcon, Photo, StartOverIcon, type Line } from './shared';
import { note } from '../visit';
import { Count, OfferTrail } from './OfferTrail';
import { StampAsk, type KioskCard } from './StampAsk';
import { Upsell } from './Upsell';

export function Cart(p: {
  lines: Line[];
  type: OrderType | null;
  setType: (t: OrderType) => void;
  name: string;
  setName: (n: string) => void;
  asks: KioskAsks & { waBill?: boolean; waReview?: boolean }; // which optional fields the owner has switched on
  popular: string[]; // the shop's best sellers, best first
  phone: string;
  setPhone: (p: string) => void;
  // The stamp card, while the owner has it on: the offers tick, this number's card, the free dish earned.
  offers: boolean;
  setOffers: (v: boolean) => void;
  stampCard: KioskCard | null;
  free: PricedLine | null;
  code: DiscountRule | null;
  onCode: (typed: string) => Promise<void>; // rejects with the reason when the code doesn't work
  onCodeRemove: () => void;
  priced: ReturnType<typeof priceOrder>;
  // The open offer, if there is one today; which rule gave this order's discount; the item total before it.
  offer: DiscountRule | null;
  from: 'typed' | 'open' | null;
  gross: number;
  combos: boolean; // the order has a combo or deal in it: no code and no offer on it
  qtyOf: (itemId: string) => number;
  setQty: (uid: string, q: number) => void;
  onEdit: (uid: string) => void;
  onAdd: (id: string) => void;
  onBack: () => void;
  onStartOver: () => void;
  note?: string | null; // why the customer was brought back here, if they were
  onPay: () => void;
}) {
  const catalog = useCatalog();
  const hasDosa = p.lines.some((l) => itemById(l.itemId, catalog)?.cat === 'dosa');
  // What this order is missing (a drink, a side…), best sellers first; never what is already in it.
  const upsell = suggestFor(
    p.lines.map((l) => l.itemId),
    catalog,
    p.popular,
    ROW,
  );
  const soldOut = p.lines.filter((l) => itemById(l.itemId, catalog)?.soldOut);
  const trail = p.offer && p.from !== 'typed' ? p.offer : null;
  const words = trail && offerWords(p.gross, trail);
  // An offer with no minimum has nothing to walk to: its card shows only once it is taking money off.
  // Nor does an order with a combo or deal in it: it gets no offer.
  const showTrail = !!words && (words.won || words.short > 0) && !p.combos;
  // While the order is short of the offer its card carries the suggestions, and a dish can go in more
  // than once. They are chosen when the card comes up and kept while the customer adds from it, so
  // the dishes don't shuffle under their finger; chosen afresh once the order falls short again.
  // Dishes that reach the offer in one tap lead the row (lib/suggest.ts).
  const short = showTrail && !words!.won;
  const topUp = useMemo(
    () =>
      short
        ? topUpFor(
            p.lines.map((l) => l.itemId),
            catalog,
            p.popular,
            words!.short,
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on purpose not on every change to the order or the menu: see above
    [short],
  );
  const [typed, setTyped] = useState('');
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const apply = async () => {
    if (!typed.trim() || checking) return;
    setChecking(true);
    setCodeErr(null);
    try {
      await p.onCode(typed);
      setTyped('');
    } catch (e) {
      // the server's own words for a code that doesn't work; a plain line when it couldn't be reached
      setCodeErr(e instanceof ApiError && e.status < 500 ? e.message : 'Couldn’t check the code. Try again.');
    }
    setChecking(false);
  };
  // A number that was started must be a whole one; an empty field is fine (it is optional).
  const badPhone = p.asks.phone && p.phone !== '' && !cleanPhone(p.phone);
  // how far the order is from the typed code's own minimum (the bill may be carrying the open offer instead)
  const typedShort = p.code && !p.combos ? discountFor(p.gross, p.code).short : 0;
  return (
    <div className="screen k-cart">
      <div className="top">
        <button className="back" onClick={p.onBack}>
          <span>
            <BackChevron />
          </span>
          Menu
        </button>
        <h1 className="disp">Your order</h1>
        <button className="over" onClick={p.onStartOver} data-testid="start-over">
          <StartOverIcon />
          Start over
        </button>
      </div>
      <div className="body">
        {p.note && (
          <div className="note-top" data-testid="cart-note">
            {p.note}
          </div>
        )}
        {p.lines.map((l, i) => {
          const it = itemById(l.itemId, catalog)!;
          const pl = p.priced.lines[i];
          return (
            <div className={`line ${it.soldOut ? 'out' : ''}`} key={l.uid} data-testid="cart-line">
              <div className="ph">
                <Photo item={it} />
              </div>
              <div>
                <h3>{it.name}</h3>
                {it.soldOut && (
                  <div className="gone" data-testid="cart-sold-out">
                    Just sold out. Please remove it.
                  </div>
                )}
                <div className="mods">
                  {/* the default of a pick-one choice (e.g. regular sugar) isn't worth a tag */}
                  {pl.mods
                    .filter((m) => m.price || m.id !== catalog.groups[m.groupId]?.defaultId)
                    .map((m) => (
                      <span key={m.groupId + m.id} className={m.price ? 'paid' : ''}>
                        {m.name}
                        {m.price ? ` +₹${m.price}` : ''}
                      </span>
                    ))}
                  {pl.notes.map((n) => (
                    <span key={n.id}>{n.label}</span>
                  ))}
                </div>
                <button className="edit" onClick={() => p.onEdit(l.uid)}>
                  Edit
                </button>
              </div>
              <div className="right">
                <span className="price">₹{pl.lineTotal}</span>
                {l.qty > 1 && <span className="each">₹{pl.unitPrice} each</span>}
                <div className="step">
                  <button onClick={() => p.setQty(l.uid, l.qty - 1)}>−</button>
                  <span>{l.qty}</span>
                  <button onClick={() => p.setQty(l.uid, l.qty + 1)}>+</button>
                </div>
              </div>
            </div>
          );
        })}
        {/* The open offer's card: while the order is short of it, in place of "Anything else?" (its
            own dishes are the ones that get there); once reached, above it. Not when a typed code is the better deal. */}
        {trail && showTrail && (
          <OfferTrail
            offer={trail}
            gross={p.gross}
            // (as the menu is now: a dish that sold out or left it since is not offered)
            picks={topUp.filter((i) => {
              const now = itemById(i.id, catalog);
              return !!now && !now.soldOut;
            })}
            qtyOf={p.qtyOf}
            onAdd={(id) => {
              note('add', 'offer');
              p.onAdd(id);
            }}
          />
        )}
        {/* a combo is the deal: say once why the offer or a typed code is not on this order */}
        {p.combos && (p.offer || p.code) && (
          <div className="combo-note" data-testid="combo-note">
            Offers and codes don’t apply to an order with a combo deal.
          </div>
        )}
        {(!trail || !showTrail || words!.won) && (
          <Upsell
            items={upsell}
            hasDosa={hasDosa}
            onAdd={(id) => {
              note('add', 'more');
              p.onAdd(id);
            }}
          />
        )}
        <div className="bill">
          <div className="rows">
            <div className="row">
              <span>
                Item total · {p.priced.itemCount} {p.priced.itemCount === 1 ? 'item' : 'items'}
              </span>
              <span className="v">₹{itemTotal(p.priced).toFixed(2)}</span>
            </div>
            {p.free && (
              <div className="row off" data-testid="free-row">
                <span>1 × {p.free.name} · 5th visit, on us</span>
                <span className="v">₹0.00</span>
              </div>
            )}
            {p.priced.savings > 0 && (
              <div className="row off" data-testid="discount-row">
                {p.from === 'open' ? (
                  <span data-testid="offer-row">Offer {p.priced.discountCode}</span>
                ) : (
                  <span>
                    Code {p.priced.discountCode}
                    <button className="rm" onClick={p.onCodeRemove} data-testid="code-remove">
                      Remove
                    </button>
                  </span>
                )}
                <span className="v">−₹{p.priced.savings.toFixed(2)}</span>
              </div>
            )}
            {packagingOf(p.priced.lines) > 0 && (
              <div className="row" data-testid="packaging-row">
                <span>Packaging · takeaway</span>
                <span className="v">₹{packagingOf(p.priced.lines).toFixed(2)}</span>
              </div>
            )}
            {/* one line for customers; the CGST / SGST split is on the phone bill */}
            <div className="row muted">
              <span>GST 5%</span>
              <span className="v">₹{(p.priced.cgst + p.priced.sgst).toFixed(2)}</span>
            </div>
            {/* the tax is to the paisa; only the amount to pay is a whole rupee, and this says by how much */}
            {p.priced.roundOff !== 0 && (
              <div className="row muted" data-testid="round-off">
                <span>Round off</span>
                <span className="v">
                  {p.priced.roundOff < 0 ? '−' : '+'}₹{Math.abs(p.priced.roundOff).toFixed(2)}
                </span>
              </div>
            )}
          </div>
          <div className="total">
            <span>To pay</span>
            {/* with an offer's card on screen the total counts to its new value; otherwise it is just the total */}
            <b data-testid="cart-total">
              <Count to={p.priced.total} fmt={(n) => `₹${n}`} live={showTrail} />
            </b>
          </div>
        </div>
        {/* the code box stays while the open offer is what came off: a typed code may do better */}
        {p.asks.codes && (!p.priced.savings || p.from === 'open') && (
          <div className="name code">
            <div>
              <b>Have a discount code?</b>
              {p.code && typedShort > 0 ? (
                <span className="warn" data-testid="code-short">
                  {p.code.code} ({describeCode(p.code)}): add ₹{typedShort} more to use it.
                </span>
              ) : p.code && p.from === 'open' ? (
                <span className="warn" data-testid="code-less">
                  {p.code.code} takes off less than the offer already on your bill.
                </span>
              ) : codeErr ? (
                <span className="warn" data-testid="code-error">
                  {codeErr}
                </span>
              ) : (
                <span>Optional. Type it here and tap Apply.</span>
              )}
            </div>
            <input
              value={typed}
              onChange={(e) => {
                setTyped(
                  e.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, '')
                    .slice(0, 16),
                );
                setCodeErr(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && apply()}
              placeholder="Code"
              aria-label="Discount code"
              autoCapitalize="characters"
              autoComplete="off"
              data-testid="code-input"
            />
            <button className="apply" onClick={apply} disabled={!typed || checking} data-testid="code-apply">
              {checking ? '…' : 'Apply'}
            </button>
          </div>
        )}
        <div className="name">
          <div>
            <b>What name should we call?</b>
            <span>Optional. We&apos;ll call your name and order number when it&apos;s ready.</span>
          </div>
          <input
            value={p.name}
            data-testid="name-input"
            onChange={(e) => p.setName(e.target.value.slice(0, 24))}
            placeholder="Your name"
            aria-label="Your name"
          />
        </div>
        {p.asks.stamps ? (
          <StampAsk
            phone={p.phone}
            setPhone={p.setPhone}
            offers={p.offers}
            setOffers={p.setOffers}
            card={p.stampCard}
            total={p.priced.total}
            free={p.free}
            bad={badPhone}
          />
        ) : (
          p.asks.phone && (
            <div className={`name ${p.asks.waBill ? 'wa' : ''}`} data-testid="phone-box">
              <div>
                <b>{p.asks.waBill ? 'Get your bill on WhatsApp' : 'Get offers and discounts'}</b>
                {badPhone ? (
                  <span className="warn" data-testid="phone-error">
                    A mobile number has 10 digits. Fix it or clear the box.
                  </span>
                ) : p.asks.waBill ? (
                  <span>
                    {p.asks.waReview
                      ? 'We will send the bill, and one message later to ask how it was.'
                      : 'We will send your bill there.'}{' '}
                    Optional. Never shared.
                  </span>
                ) : (
                  <span>Share your number and we’ll send them on WhatsApp now and then. Optional. Never shared.</span>
                )}
                {/* with the box for the bill, offers are the customer's own tick, never ticked for them */}
                {p.asks.waBill && (
                  <label className="wa-tick">
                    <input
                      type="checkbox"
                      checked={p.offers}
                      onChange={(e) => p.setOffers(e.target.checked)}
                      data-testid="offers-tick"
                    />
                    <i aria-hidden="true" />
                    Send me offers and discounts too. If you want them, tick this.
                  </label>
                )}
              </div>
              <input
                value={p.phone}
                onChange={(e) => p.setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit mobile"
                aria-label="Phone number"
                inputMode="numeric"
                autoComplete="off"
                data-testid="phone-input"
              />
            </div>
          )
        )}
      </div>
      <div className="foot">
        <div className="eat">
          <span className="q">Dine in or takeaway?</span>
          <button
            className={p.type === 'dine_in' ? 'on' : ''}
            onClick={() => p.setType('dine_in')}
            data-testid="dine-in"
          >
            <DineIcon />
            Dine in
          </button>
          <button
            className={p.type === 'takeaway' ? 'on' : ''}
            onClick={() => p.setType('takeaway')}
            data-testid="takeaway"
          >
            <BagIcon />
            Takeaway
          </button>
        </div>
        <button
          className="btn-benne"
          onClick={p.onPay}
          disabled={!p.type || soldOut.length > 0 || badPhone}
          data-testid="continue-to-pay"
        >
          <span>
            {soldOut.length
              ? 'Remove the sold-out dish'
              : badPhone
                ? 'Check the phone number'
                : p.type
                  ? 'Continue to pay'
                  : 'Choose dine in or takeaway'}
          </span>
          <span className="amt">
            ₹{p.priced.total}
            <i className="go">
              <Chevron />
            </i>
          </span>
        </button>
      </div>
    </div>
  );
}
