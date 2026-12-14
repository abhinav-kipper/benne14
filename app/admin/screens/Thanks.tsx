'use client';
// Offers → Customers → "Say thank you": a thank-you with an offer, sent one customer at a time from
// the owner's own WhatsApp (lib/thanks.ts). The app sends nothing: each green button opens that
// customer's chat with the words typed, and coming back the sheet asks whether the message went;
// only "Sent" ticks them off. A tick comes off with a tap, and every change has an Undo for a few
// seconds. The words, the code and the ticks stay on this phone; each new code starts afresh.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usable, type Customer, type DiscountCode } from '@/lib/discounts';
import { cleared, greeting, messageFor, swapCode, thanksText, untick, waLink, withTick, type Sent } from '@/lib/thanks';
import { Grab } from './Grab';

const KEY = 'benne14.thanks';
interface Kept {
  code?: string | null; // the code picked; null: "just a thank you"; missing: never picked
  body: string | null; // the owner's own words; null: the suggested ones
  sent: Sent; // code (or "-") → phone → when the owner said the message went
  ask?: string | null; // the customer whose chat was opened last, waiting for "Sent" or "Not yet"
}
const read = (): Kept => {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (k && typeof k === 'object' && k.sent && typeof k.sent === 'object') return k as Kept;
  } catch {
    // a phone with storage off: start empty
  }
  return { body: null, sent: {} };
};
const write = (k: Kept) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(k));
  } catch {
    // not kept past this visit; the buttons still work
  }
};

// The codes worth sending: on, not ended, and not the kiosk's own offer (that one applies by itself).
export const thankCodes = (codes: DiscountCode[], today: string) => codes.filter((c) => usable(c, today) && !c.auto);

export interface Thanks {
  code: DiscountCode | null;
  pick: (code: string | null) => void;
  body: string;
  edited: boolean;
  setBody: (t: string) => void;
  reset: () => void;
  sent: (phone: string) => boolean;
  when: (phone: string) => string | null;
  ask: string | null;
  open: (phone: string) => void;
  answer: (went: boolean) => void;
  untick: (phone: string) => void;
  clear: () => void;
  undo: { said: string; at: number } | null;
  takeBack: () => void;
  link: (c: Customer) => string;
}

const UNDO_MS = 6000;

export function useThanks(codes: DiscountCode[], today: string): Thanks {
  const [k, setK] = useState<Kept>({ body: null, sent: {} });
  useEffect(() => setK(read()), []);
  // the last change, to put back: what to say, and the ticks before it
  const [undo, setUndo] = useState<{ said: string; at: number; before: Sent } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [undo]);
  const save = (next: Kept) => {
    setK(next);
    write(next);
  };
  const can = thankCodes(codes, today);
  // the code picked while it still works, else the newest that does; none if the owner said so
  const code = k.code === null ? null : (can.find((c) => c.code === k.code) ?? can.at(-1) ?? null);
  const body = k.body ?? thanksText(code, today);
  const tick = code?.code ?? '-';
  const change = (sent: Sent, said: string, answered = false) => {
    setUndo({ said, at: Date.now(), before: k.sent });
    save({ ...k, code: code?.code ?? null, sent, ask: answered ? null : k.ask });
  };
  return {
    code,
    pick: (c) => {
      const to = can.find((x) => x.code === c) ?? null;
      // the owner's own words keep their wording with the new code in them; words with no code to
      // swap (or no code wanted now) go back to the suggested ones, which say the offer right
      const from = code?.code;
      const keep = k.body !== null && to && from && k.body.includes(from);
      // (kept by name: a code just made is not in the list until it loads again)
      save({ ...k, code: c, body: keep ? swapCode(k.body!, from, to.code) : null });
    },
    body,
    edited: k.body !== null,
    setBody: (t) => save({ ...k, code: code?.code ?? null, body: t }),
    reset: () => save({ ...k, body: null }),
    sent: (phone) => !!k.sent[tick]?.[phone],
    when: (phone) => k.sent[tick]?.[phone] ?? null,
    ask: k.ask ?? null,
    // the chat opens: the code is settled, and the sheet waits to hear whether the message went
    open: (phone) => {
      setUndo(null);
      save({ ...k, code: code?.code ?? null, ask: phone });
    },
    answer: (went) => {
      if (!k.ask) return;
      if (!went) return save({ ...k, ask: null });
      change(withTick(k.sent, tick, k.ask, new Date().toISOString()), 'Ticked off', true);
    },
    untick: (phone) => change(untick(k.sent, tick, phone), 'Tick taken off'),
    clear: () => change(cleared(k.sent, tick), 'Ticks cleared'),
    undo: undo && { said: undo.said, at: undo.at },
    takeBack: () => {
      if (!undo) return;
      save({ ...k, sent: undo.before, ask: null });
      setUndo(null);
    },
    link: (c) => waLink(c.phone, messageFor(c.name, body)),
  };
}

// WhatsApp's mark: a speech bubble with a handset in it.
export const WaGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="g-wa">
    <path
      d="M12 2.6a9.4 9.4 0 0 0-8.1 14.2L2.6 21.4l4.7-1.2A9.4 9.4 0 1 0 12 2.6z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    <path
      d="M8.7 7.4c.3-.3.8-.3 1 .1l.9 1.9c.1.3 0 .6-.2.8l-.6.6c.6 1.3 1.6 2.3 2.9 2.9l.6-.6c.2-.2.5-.3.8-.2l1.9.9c.4.2.4.7.1 1l-.7.8c-.5.5-1.3.6-2 .3-2.3-1-4.1-2.8-5.1-5.1-.3-.7-.2-1.5.3-2z"
      fill="currentColor"
    />
  </svg>
);
const TickGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="g-tick">
    <path
      d="M5.5 12.5l4.2 4.2 8.8-9.4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// One customer's button: green, it opens WhatsApp on their chat with the words typed; once they are
// ticked off it is a tick, and a tap takes the tick off (with an Undo).
function WaButton({ c, t }: { c: Customer; t: Thanks }) {
  const who = c.name ?? c.phone;
  if (t.sent(c.phone))
    return (
      <button
        className="ty-wa sent"
        onClick={() => t.untick(c.phone)}
        aria-label={`Sent to ${who}. Tap to take the tick off`}
        data-testid={`wa-${c.phone}`}
      >
        <WaGlyph />
        <TickGlyph />
      </button>
    );
  return (
    <a
      className="ty-wa"
      href={t.link(c)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => t.open(c.phone)}
      aria-label={`Send on WhatsApp to ${who}`}
      data-testid={`wa-${c.phone}`}
    >
      <WaGlyph />
      <TickGlyph />
    </a>
  );
}

const fmt = (p: string) => `${p.slice(0, 5)} ${p.slice(5)}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

export function ThanksSheet(p: {
  t: Thanks;
  codes: DiscountCode[];
  today: string;
  customers: Customer[];
  codeBox: boolean; // the kiosk's "Discount code box": without it nobody can type the code
  close: () => void;
  newCode: () => void;
}) {
  const { t } = p;
  const can = thankCodes(p.codes, p.today);
  const list = p.customers.filter((c) => c.offers !== false);
  const done = list.filter((c) => t.sent(c.phone)).length;
  const ta = useRef<HTMLTextAreaElement>(null);
  // the box grows with the words, as a WhatsApp message does
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }, [t.body]);
  const example = list[0]?.name ?? 'Rahul';
  const [wiping, setWiping] = useState(false); // "Start again" asked, waiting for Clear or Cancel
  const asking = t.ask ? list.find((c) => c.phone === t.ask) : undefined;

  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet i-sheet ty" data-testid="thanks-sheet">
        <Grab close={p.close} />
        <div className="hd">
          <div>
            <span className="eyebrow">WhatsApp</span>
            <div className="disp ttl">Say thank you</div>
          </div>
          {done > 0 && (
            <button className="ty-again" onClick={() => setWiping(true)} data-testid="thanks-start-again">
              Start again
            </button>
          )}
        </div>
        <div className="ty-prog" data-testid="thanks-progress">
          <div className="ty-bar">
            <i style={{ transform: `scaleX(${list.length ? done / list.length : 0})` }} />
          </div>
          <span aria-live="polite">
            {done === list.length && done > 0 ? 'Everyone thanked' : `${done} of ${list.length} sent`}
          </span>
        </div>

        <div className="field">
          <div className="lbl">Offer</div>
          <div className="pick" role="radiogroup" aria-label="Offer">
            {can.map((c) => (
              <button
                key={c.code}
                role="radio"
                aria-checked={t.code?.code === c.code}
                className={t.code?.code === c.code ? 'on' : ''}
                onClick={() => t.pick(c.code)}
                data-testid={`thanks-code-${c.code}`}
              >
                <span>
                  {c.code}
                  <small>
                    {c.kind === 'percent' ? `${c.value}% off` : `₹${c.value} off`}
                    {c.expiresOn ? ` · till ${short(c.expiresOn)}` : ''}
                  </small>
                </span>
                <i className="r" />
              </button>
            ))}
            <button
              role="radio"
              aria-checked={!t.code}
              className={!t.code ? 'on' : ''}
              onClick={() => t.pick(null)}
              data-testid="thanks-code-none"
            >
              <span>Just a thank you</span>
              <i className="r" />
            </button>
            <button className="ty-new" onClick={p.newCode} data-testid="thanks-new-code">
              <span>Make a code</span>
              <span className="go" aria-hidden="true">
                +
              </span>
            </button>
          </div>
          {t.code && !p.codeBox && (
            <p className="err" data-testid="thanks-codebox">
              The kiosk&rsquo;s code box is off, so customers cannot type this code. Switch on &ldquo;Discount code
              box&rdquo; at the top of Offers first.
            </p>
          )}
        </div>

        <div className="field">
          <div className="lbl">Message</div>
          <div className="ty-chat">
            <div className="ty-bubble">
              <span className="ty-hi">{greeting(example)}</span>
              <textarea
                ref={ta}
                className="ty-ta"
                value={t.body}
                onChange={(e) => t.setBody(e.target.value.slice(0, 900))}
                rows={4}
                aria-label="Message"
                data-testid="thanks-text"
              />
            </div>
          </div>
          <p className="was">
            Each customer gets their own name.
            {t.edited && (
              <>
                {' '}
                <button className="ty-link" onClick={t.reset} data-testid="thanks-reset">
                  Use the suggested words
                </button>
              </>
            )}
          </p>
        </div>

        <div className="field">
          <div className="lbl">{list.length} agreed to offers</div>
          {list.length === 0 ? (
            <p className="was">Nobody yet. Numbers come from the kiosk.</p>
          ) : (
            <div className="ty-list">
              {list.map((c) => (
                <div className={'ty-row' + (t.sent(c.phone) ? ' sent' : '')} key={c.phone} data-testid="thanks-row">
                  <div className="ty-who">
                    <b>{c.name ?? 'No name'}</b>
                    <small>
                      {t.when(c.phone)
                        ? `Sent ${short(t.when(c.phone)!.slice(0, 10))}`
                        : `${fmt(c.phone)} · last ${short(c.lastOrderAt.slice(0, 10))}`}
                    </small>
                  </div>
                  <WaButton c={c} t={t} />
                </div>
              ))}
            </div>
          )}
          <p className="was">
            WhatsApp opens with the message typed. Press Send there, then come back and say it went. Tap a tick to take
            it off.
          </p>
        </div>

        {/* one card at the bottom: "did it go?", "clear every tick?", or the last change with its Undo */}
        {wiping ? (
          <div className="ty-slip" role="alertdialog" aria-label="Start again" data-testid="thanks-wipe">
            <div className="ty-q">
              <b>{done === 1 ? 'Take the 1 tick off?' : `Take all ${done} ticks off?`}</b>
              <small>Nobody gets a message. Everyone shows as not sent yet.</small>
            </div>
            <div className="ty-btns">
              <button onClick={() => setWiping(false)}>Cancel</button>
              <button
                className="go red"
                onClick={() => {
                  t.clear();
                  setWiping(false);
                }}
                data-testid="thanks-clear"
              >
                Clear ticks
              </button>
            </div>
          </div>
        ) : asking ? (
          <div className="ty-slip" role="alertdialog" aria-label="Did the message go?" data-testid="thanks-ask">
            <div className="ty-q">
              <b>Did the message to {asking.name ?? fmt(asking.phone)} go?</b>
              <small>Only a sent message gets a tick.</small>
            </div>
            <div className="ty-btns">
              <button onClick={() => t.answer(false)} data-testid="thanks-notyet">
                Not yet
              </button>
              <button className="go" onClick={() => t.answer(true)} data-testid="thanks-sent">
                Sent
              </button>
            </div>
          </div>
        ) : (
          t.undo && (
            <div className="ty-slip ty-undo" key={t.undo.at} role="status" data-testid="thanks-undone">
              <TickGlyph />
              <span>{t.undo.said}</span>
              <button onClick={t.takeBack} data-testid="thanks-undo">
                Undo
              </button>
            </div>
          )
        )}
      </div>
    </>
  );
}
