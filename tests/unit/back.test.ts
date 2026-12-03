import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the browser's history: entries, and a Back that tells the page afterwards.
function browser() {
  let depth = 0;
  const heard: (() => void)[] = [];
  const pending: (() => void)[] = [];
  vi.stubGlobal('window', { addEventListener: (_: string, f: () => void) => heard.push(f) });
  vi.stubGlobal('history', {
    pushState: () => void depth++,
    go: (n: number) =>
      void pending.push(() => {
        depth += n;
        heard.forEach((f) => f());
      }),
  });
  return {
    depth: () => depth,
    // the browser gets round to the steps back the page asked for
    settle: () => {
      vi.runAllTimers();
      pending.splice(0).forEach((f) => f());
    },
    // the owner presses Back
    pressBack: () => {
      depth--;
      heard.forEach((f) => f());
    },
  };
}

describe("Android's Back in the owner app", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  it('closes the thing opened last, one press each', async () => {
    const b = browser();
    const { onBack } = await import('@/app/admin/back');
    const closed: string[] = [];
    onBack(() => closed.push('page'));
    onBack(() => closed.push('sheet'));
    expect(b.depth()).toBe(2);
    b.pressBack();
    expect(closed).toEqual(['sheet']);
    b.pressBack();
    expect(closed).toEqual(['sheet', 'page']);
    b.pressBack(); // nothing open: nothing of ours runs
    expect(closed).toEqual(['sheet', 'page']);
  });

  it('a sheet closed by its own button gives its history step back, and closes nothing else', async () => {
    const b = browser();
    const { onBack } = await import('@/app/admin/back');
    const closed: string[] = [];
    onBack(() => closed.push('page'));
    const gone = onBack(() => closed.push('sheet'));
    gone();
    b.settle();
    expect(b.depth()).toBe(1);
    expect(closed).toEqual([]);
    b.pressBack();
    expect(closed).toEqual(['page']);
  });

  it('one sheet handing over to the next leaves one step, and Back closes the new one', async () => {
    const b = browser();
    const { onBack } = await import('@/app/admin/back');
    const closed: string[] = [];
    const first = onBack(() => closed.push('first'));
    first();
    onBack(() => closed.push('second')); // opens before the browser has stepped back
    b.settle();
    expect(b.depth()).toBe(1);
    expect(closed).toEqual([]);
    b.pressBack();
    expect(closed).toEqual(['second']);
  });

  it('two closing in the same moment (Technical left by a tab) step back once, over both', async () => {
    const b = browser();
    const { onBack } = await import('@/app/admin/back');
    const closed: string[] = [];
    const system = onBack(() => closed.push('system'));
    const tech = onBack(() => closed.push('tech'));
    expect(b.depth()).toBe(2);
    tech();
    system();
    b.settle();
    expect(b.depth()).toBe(0);
    expect(closed).toEqual([]);
    // and the next thing opened is closed by the next Back: no press was swallowed
    onBack(() => closed.push('sheet'));
    b.pressBack();
    expect(closed).toEqual(['sheet']);
  });

  it('closing after Back already closed it does nothing', async () => {
    const b = browser();
    const { onBack } = await import('@/app/admin/back');
    const gone = onBack(() => {});
    b.pressBack();
    gone();
    b.settle();
    expect(b.depth()).toBe(0);
  });
});
