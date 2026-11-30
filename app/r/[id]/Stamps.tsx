'use client';
// The stamp card on the phone bill: a silver panel to scratch for today's friend, the card itself,
// or (for an order placed without a number) a small box to give one. Shows nothing at all while the
// owner has the card off, and nothing if the card cannot be fetched: the bill must never wait on it.
import { useEffect, useRef, useState } from 'react';
import { GangCard, memberAt, REWARD_WORDS, SAY } from '@/components/Gang';
import { api, ApiError } from '@/lib/client';
import { cleanPhone } from '@/lib/discounts';
import { MIN_BILL, VISITS } from '@/lib/loyalty';
import type { BillCard } from '@/lib/stamps';
import { Scratch } from './Scratch';

type Card = Extract<BillCard, { state: 'card' }>;

// "Already scratched" is remembered on this phone, per order. A phone that cannot remember just scratches again.
const key = (id: string) => `benne14.scratched.${id}`;
const wasScratched = (id: string) => {
  try {
    return localStorage.getItem(key(id)) === '1';
  } catch {
    return false;
  }
};

// What the host says when there is nothing to scratch on this bill.
function plainLine(c: Card) {
  if (c.today === 'reward') return `Your ${REWARD_WORDS} is earned. A new card starts on your next visit.`;
  if (c.today === 'stamp') return 'Today’s friend is on your card. See you next time.';
  if (c.have === VISITS - 1) return `Your next order of ₹${MIN_BILL} or more comes with a free ${REWARD_WORDS}.`;
  return `Every visit of ₹${MIN_BILL} or more adds a friend. Type the same number next time.`;
}

export function Stamps({ id, status }: { id: string; status: string }) {
  const [card, setCard] = useState<BillCard | null>(null);
  const [done, setDone] = useState(false); // scratched, now or on an earlier look at this bill
  const [fresh, setFresh] = useState(false); // scratched just now: the stamp lands and the host hops
  // Asked again whenever the order moves on (an unpaid order has no card yet). A failed request is
  // tried a few more times, quietly; until one answers the page is the bill as it always was.
  useEffect(() => {
    let live = true;
    let tries = 0;
    let t: ReturnType<typeof setTimeout>;
    const ask = () =>
      api
        .billCard(id)
        .then((c) => live && setCard(c))
        .catch(() => {
          if (live && ++tries < 4) t = setTimeout(ask, 5000);
        });
    ask();
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [id, status]);
  useEffect(() => setDone(wasScratched(id)), [id]);

  if (!card || card.state === 'off') return null;
  if (card.state === 'nophone') return card.canAttach ? <Keep id={id} onKept={setCard} /> : null;
  if (!card.scratch || card.friend === null)
    return (
      <div className="gang-bill" data-testid="stamps">
        <GangCard have={card.have} line={plainLine(card)} />
      </div>
    );
  const place = card.friend; // 0 to 3 a friend, 4 the free dish
  const who = memberAt(place);
  const prize = place === VISITS - 1;
  const reveal = () => {
    setDone(true);
    setFresh(true);
    try {
      localStorage.setItem(key(id), '1');
    } catch {
      // no storage: it will ask to be scratched again next time
    }
  };
  return (
    <div className="gang-bill" data-testid="stamps">
      <Scratch done={done} onDone={reveal} party={prize && fresh}>
        <div className="gang-who">{who.art}</div>
        <div>
          <div className="gang-small">{prize ? 'Fifth visit' : `Stamp ${place + 1} of ${VISITS - 1}`}</div>
          <div className="gang-met" data-testid="scratch-met">
            {who.name} <em>{who.quip}</em>
          </div>
          <div className="gang-of" data-testid="scratch-of">
            {place + 1} of {VISITS}
          </div>
        </div>
      </Scratch>
      {/* until it is scratched, the card is as it was before today */}
      <GangCard
        have={done ? card.have : place}
        fresh={fresh ? place : null}
        hop={fresh}
        line={done ? SAY[place].after : SAY[place].before}
      />
    </div>
  );
}

// An order placed without a number: the customer can still put today's visit on a card.
function Keep({ id, onKept }: { id: string; onKept: (c: BillCard) => void }) {
  const [phone, setPhone] = useState('');
  const [offers, setOffers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const keep = async () => {
    if (busy) return;
    const clean = cleanPhone(phone);
    if (!clean) {
      setErr('A mobile number has 10 digits.');
      box.current?.focus();
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      onKept(await api.keepCard(id, clean, offers));
    } catch (e) {
      setErr(e instanceof ApiError && e.status < 500 ? e.message : 'Couldn’t save it. Try again.');
      setBusy(false);
    }
  };
  return (
    <div className="gang-keep" data-testid="stamps-keep">
      <h3 className="disp">Collect today’s friend? Type your number</h3>
      <div className="gang-keep-row">
        <input
          ref={box}
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
            setErr(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && keep()}
          placeholder="10-digit mobile"
          aria-label="Phone number"
          inputMode="numeric"
          autoComplete="tel-national"
          data-testid="keep-phone"
        />
        <button onClick={keep} disabled={busy} data-testid="keep-go">
          {busy ? '…' : 'Keep'}
        </button>
      </div>
      <label>
        <input
          type="checkbox"
          checked={offers}
          onChange={(e) => setOffers(e.target.checked)}
          data-testid="keep-offers"
        />
        <span>Send me offers on WhatsApp too. Optional. Never shared.</span>
      </label>
      {err ? (
        <p className="gang-warn" data-testid="keep-error">
          {err}
        </p>
      ) : (
        <p>That is your card. Type the same number next time and the gang grows.</p>
      )}
    </div>
  );
}
