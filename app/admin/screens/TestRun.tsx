'use client';
// Technical detail → Test run: for half an hour the shop's kiosk places test orders in place of real
// ones (no money taken, nothing counted). Kept here, behind the staff PIN, so it is not switched on
// by a slip of the finger: the kiosk takes no real orders while it is on.
import { useCallback, useEffect, useState } from 'react';
import { PinGate } from '@/components/PinGate';
import { admin, ApiError, usePoll, type TestRun } from '@/lib/client';
import { TEST_RUN_MIN } from '@/lib/orders';
import type { Ctx } from './shared';

export const minutesLeft = (until: string, now: number) => Math.max(1, Math.ceil((Date.parse(until) - now) / 60_000));

export function TestRunBox({ pin, onAuthError }: Pick<Ctx, 'pin' | 'onAuthError'>) {
  const [run, setRun] = useState<TestRun | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const load = useCallback(async () => {
    try {
      setRun(await admin.testRun(pin));
      setNow(Date.now());
    } catch (e) {
      onAuthError(e);
    }
  }, [pin, onAuthError]);
  useEffect(() => void load(), [load]);
  usePoll(load, 15_000, !!run?.until);
  const change = async (on: boolean, staffPin?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      setRun(await admin.setTestRun(pin, on, staffPin));
      setNow(Date.now());
    } catch (e) {
      onAuthError(e);
      setMsg(e instanceof ApiError ? e.message : 'No internet. Try again.');
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };
  const on = !!run?.until && Date.parse(run.until) > now;
  return (
    <div className="mcat" data-testid="tech-testrun">
      <h3>Test run</h3>
      {on ? (
        <>
          <div className="prob warn" data-testid="testrun-on">
            <b>On now.</b>
            <span>The kiosk is not taking real orders. Off by itself in {minutesLeft(run!.until!, now)} min.</span>
          </div>
          <div className="actions">
            <button className="btn y" onClick={() => change(false)} disabled={busy} data-testid="testrun-stop">
              Stop the test run
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="was">
            Turns the shop’s kiosk into a test: no money is taken and nothing is counted in reports. Test orders reach
            the kitchen and the TV marked TEST. Switches itself off after {TEST_RUN_MIN} minutes.
          </div>
          <div className="actions">
            <button
              className="btn o"
              onClick={() => setAsking(true)}
              disabled={busy || !run}
              data-testid="testrun-start"
            >
              Start a test run
            </button>
          </div>
          <div className="was">Asks for the staff PIN first.</div>
        </>
      )}
      {msg && (
        <div className="was bad" data-testid="testrun-msg">
          {msg}
        </div>
      )}
      {run && run.orders > 0 && (
        <div className="was" data-testid="testrun-count">
          {run.orders} test {run.orders === 1 ? 'order' : 'orders'} today. They are removed when the next day’s test run
          starts.
        </div>
      )}
      {asking && (
        <div className="trpin" data-testid="testrun-pin">
          <PinGate
            title="Start a test run?"
            ask={`The kiosk stops taking real orders for ${TEST_RUN_MIN} minutes. Staff PIN to start.`}
            note={null}
            onPin={(p) => change(true, p)}
          />
          <button className="trcancel" onClick={() => setAsking(false)} data-testid="testrun-cancel">
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
