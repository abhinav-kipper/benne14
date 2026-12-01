'use client';
// The stamp card in the cart, shown in place of the plain phone row while the owner has the card on:
// the yellow card, the number box, and a tick box of its own for offers on WhatsApp.
import { useCallback, useEffect, useState } from 'react';
import { GangCard, REWARD_WORDS, SAY } from '@/components/Gang';
import { api } from '@/lib/client';
import { cleanPhone } from '@/lib/discounts';
import { MIN_BILL, VISITS, type StampCard } from '@/lib/loyalty';
import type { PricedLine } from '@/lib/pricing';

export type KioskCard = Pick<StampCard, 'have' | 'rewardDue' | 'today'>;

// The card of the number in the box, asked for once the number is whole and the typing has stopped.
// Any failure just leaves no card: the cart then shows the invitation, and ordering is never held up.
export function useStampCard(on: boolean, typed: string) {
  const phone = on ? cleanPhone(typed) : null;
  const [got, setGot] = useState<{ phone: string; card: KioskCard } | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!phone) return;
    let live = true;
    const t = setTimeout(
      () =>
        api
          .card(phone)
          .then((card) => live && setGot({ phone, card }))
          .catch(() => live && setGot(null)),
      300,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [phone, again]);
  const refresh = useCallback(() => setAgain((n) => n + 1), []);
  return { card: phone && got?.phone === phone ? got.card : null, refresh };
}

// What the host says and what stands beside the count, for this number and this order.
export function kioskWords(card: KioskCard | null, total: number, free: boolean): { line: string; foot?: string } {
  const short = MIN_BILL - total;
  if (!card) return { line: SAY[0].kiosk };
  if (card.today === 'reward')
    return { line: `Your ${REWARD_WORDS} is earned today. A new card starts on your next visit.` };
  if (card.rewardDue) {
    if (free) return { line: SAY[VISITS - 1].kiosk, foot: `Fifth visit, ${REWARD_WORDS} earned` };
    if (short > 0) return { line: `Fifth visit! Add ₹${short} more and your ${REWARD_WORDS} is on us.` };
    return { line: `Fifth visit! The ${REWARD_WORDS} is off the menu right now, so it waits for your next visit.` };
  }
  if (card.today === 'stamp') return { line: 'Welcome back! Today’s friend is already on your card.' };
  if (short > 0) return { line: `Add ₹${short} more to collect a friend today.` };
  return { line: SAY[Math.min(card.have, VISITS - 2)].kiosk };
}

export function StampAsk(p: {
  phone: string;
  setPhone: (v: string) => void;
  offers: boolean;
  setOffers: (v: boolean) => void;
  card: KioskCard | null;
  total: number;
  free: PricedLine | null; // the free dish this order will carry, if it has earned one
  bad: boolean; // a number was started and is not a whole one
}) {
  const words = kioskWords(p.card, p.total, !!p.free);
  return (
    <div className="gang-ask" data-testid="stamp-ask">
      <GangCard big have={p.card?.have ?? 0} line={words.line} foot={words.foot} />
      <div className="gang-num">
        <input
          value={p.phone}
          onChange={(e) => p.setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
          placeholder="10-digit mobile"
          aria-label="Phone number"
          inputMode="numeric"
          autoComplete="off"
          data-testid="phone-input"
        />
        <label>
          <input
            type="checkbox"
            checked={p.offers}
            onChange={(e) => p.setOffers(e.target.checked)}
            data-testid="offers-tick"
          />
          <i aria-hidden="true" />
          <span>
            Send me offers on WhatsApp too.
            {p.bad ? (
              <small className="gang-warn" data-testid="phone-error">
                A mobile number has 10 digits. Fix it or clear the box.
              </small>
            ) : (
              <small>Optional. Never shared.</small>
            )}
          </span>
        </label>
      </div>
    </div>
  );
}
