import {
  PROGRESSION_ACK_WAIT_MS,
  ProgressionAckWait,
} from '../progressionAckWait';

type Verdict = { readonly behind: readonly string[] };

async function drain(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

describe('ProgressionAckWait', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  function harness(initial: Verdict, inFlight: (id: string) => boolean) {
    let verdict = initial;
    const evaluate = jest.fn(async () => verdict);
    const wait = new ProgressionAckWait();
    const input = {
      evaluate,
      behindOf: (v: Verdict) => (v.behind.length === 0 ? null : v.behind),
      inFlight: async (id: string) => inFlight(id),
    };
    return {
      wait,
      evaluate,
      run: () => wait.evaluate(input),
      set: (next: Verdict) => {
        verdict = next;
      },
    };
  }

  it('answers a verdict nobody is behind in at once', async () => {
    const h = harness({ behind: [] }, () => true);
    await expect(h.run()).resolves.toEqual({ behind: [] });
    expect(h.evaluate).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('refuses at once when any behind participant has nothing in flight', async () => {
    const h = harness({ behind: ['live', 'absent'] }, (id) => id === 'live');
    await expect(h.run()).resolves.toEqual({ behind: ['live', 'absent'] });
    expect(h.evaluate).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('re-evaluates on an acknowledgement and answers the converged verdict', async () => {
    const h = harness({ behind: ['guest'] }, () => true);
    let settled: Verdict | null = null;
    void h.run().then((v) => {
      settled = v;
    });
    await drain();
    expect(settled).toBeNull();
    h.set({ behind: [] });
    h.wait.notify();
    await drain();
    expect(settled).toEqual({ behind: [] });
    expect(h.evaluate).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('keeps waiting while a re-evaluation is still behind on in-flight work', async () => {
    const h = harness({ behind: ['a', 'b'] }, () => true);
    let settled: Verdict | null = null;
    void h.run().then((v) => {
      settled = v;
    });
    await drain();
    h.set({ behind: ['b'] });
    h.wait.notify();
    await drain();
    expect(settled).toBeNull();
    h.set({ behind: [] });
    h.wait.notify();
    await drain();
    expect(settled).toEqual({ behind: [] });
  });

  it('answers the last verdict unchanged once the window runs out', async () => {
    const refusal = { behind: ['guest'] };
    const h = harness(refusal, () => true);
    let settled: Verdict | null = null;
    void h.run().then((v) => {
      settled = v;
    });
    await drain();
    jest.advanceTimersByTime(PROGRESSION_ACK_WAIT_MS - 1);
    await drain();
    expect(settled).toBeNull();
    jest.advanceTimersByTime(1);
    await drain();
    expect(settled).toBe(refusal);
    expect(h.evaluate).toHaveBeenCalledTimes(1);
  });

  it('stops waiting when a participant it waited on drops out of flight', async () => {
    let live = true;
    const h = harness({ behind: ['guest'] }, () => live);
    let settled: Verdict | null = null;
    void h.run().then((v) => {
      settled = v;
    });
    await drain();
    live = false;
    h.wait.notify();
    await drain();
    expect(settled).toEqual({ behind: ['guest'] });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('answers a second command at once while one is waiting, with no second timer', async () => {
    const h = harness({ behind: ['guest'] }, () => true);
    void h.run();
    await drain();
    expect(jest.getTimerCount()).toBe(1);
    await expect(h.run()).resolves.toEqual({ behind: ['guest'] });
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(PROGRESSION_ACK_WAIT_MS);
    await drain();
    // The waiter is released, so the next command may wait again.
    void h.run();
    await drain();
    expect(jest.getTimerCount()).toBe(1);
  });
});
