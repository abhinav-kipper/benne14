'use client';
// A test run on the kiosk (owner app → System → Technical detail): a strip across every screen says
// so, and the pay step asks for the staff PIN in place of a payment. No customer can finish a test
// order by themselves, and no QR is ever shown for one.
import { useCallback, useState } from 'react';
import { PinGate } from '@/components/PinGate';
import { ApiError } from '@/lib/client';

export function TestBanner() {
  return (
    <div className="k-testbar" data-testid="test-banner">
      Test run<small>No payment is taken. Ask staff.</small>
    </div>
  );
}

// The pay step of a test order. `ask()` shows the PIN pad and answers with the PIN staff typed; Back
// refuses with a silent error, so the pay screen is as it was before the tap.
export function useTestPin() {
  const [open, setOpen] = useState<{ ok: (pin: string) => void; no: (e: Error) => void } | null>(null);
  const ask = useCallback(() => new Promise<string>((ok, no) => setOpen({ ok, no })).finally(() => setOpen(null)), []);
  const close = useCallback(() => setOpen(null), []);
  const sheet = open && (
    <div className="k-testpin" data-testid="test-pin">
      <PinGate
        title="Test order"
        ask="Staff PIN to send it to the kitchen. No money is taken."
        note={null}
        // checked by the test checkout itself, with wrong tries counted apart from the kitchen's PIN
        unchecked
        onPin={open.ok}
      />
      <button className="tback" onClick={() => open.no(new ApiError('', 499))} data-testid="test-pin-back">
        Back
      </button>
    </div>
  );
  return { ask, sheet, close };
}
