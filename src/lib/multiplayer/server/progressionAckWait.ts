/**
 * The bounded wait a progression command takes for acknowledgements that
 * are already in flight (row 2.3.45; master ruling 2026-12-11).
 *
 * WHY: the co-op host saves before it advances, and on a journal-native
 * campaign that save appends a checkpoint the server publishes to every
 * guest. The host's AdvanceDay follows a few milliseconds later, so the
 * convergence gate judged it before any guest could have applied, let
 * alone acknowledged, the checkpoint the host had just caused, and refused.
 * Nothing retried, so the day never moved (Nightly co-op journey, red
 * 3/3 on 00cb29b21 and flaky before it).
 *
 * The rule: when EVERY participant a progression verdict names as behind
 * still has the head in flight to it - handed to a live connection and
 * not yet acknowledged - the command waits for those acknowledgements, up
 * to `PROGRESSION_ACK_WAIT_MS`, re-evaluating after each one. Anyone
 * absent or not yet handed the head is refused at once, exactly as
 * before, and a wait that runs out returns the last verdict unchanged, so
 * the refusal a client sees is today's refusal. Only one command per
 * campaign waits; a second one arriving meanwhile is answered at once.
 *
 * The wait sits outside every lock and queue: acknowledgements arrive on
 * the guests' own sockets, which are never serialized behind the host's
 * command, so a wait can always be woken by the frame it waits for.
 */

/** How long a progression command waits for in-flight acknowledgements. */
export const PROGRESSION_ACK_WAIT_MS = 2_000;

/** One evaluation of a progression gate, with the participants it waits on. */
export interface IProgressionAckWaitInput<T> {
  /** Re-runs the gate. Called once, then again after each acknowledgement. */
  readonly evaluate: () => Promise<T>;
  /**
   * The participants this verdict refuses for being behind, or null when
   * the verdict is not a behind refusal (it admits, or it refuses for a
   * reason no acknowledgement can clear).
   */
  readonly behindOf: (verdict: T) => readonly string[] | null;
  /** Whether the head is in flight to this participant: handed, not yet acknowledged. */
  readonly inFlight: (participantId: string) => Promise<boolean>;
}

export class ProgressionAckWait {
  private waiting = false;
  private readonly wakers = new Set<() => void>();

  /**
   * An acknowledgement was recorded, or a connection went away: the
   * waiting command, if any, evaluates again now.
   */
  notify = (): void => {
    for (const wake of Array.from(this.wakers)) wake();
  };

  /** Evaluate, waiting on in-flight acknowledgements as described above. */
  evaluate = async <T>(input: IProgressionAckWaitInput<T>): Promise<T> => {
    let verdict = await input.evaluate();
    if (this.waiting || !(await this.worthWaiting(verdict, input))) {
      return verdict;
    }
    this.waiting = true;
    const deadline = Date.now() + PROGRESSION_ACK_WAIT_MS;
    try {
      for (;;) {
        const remaining = deadline - Date.now();
        if (remaining <= 0 || !(await this.nextNotification(remaining))) {
          return verdict;
        }
        verdict = await input.evaluate();
        if (!(await this.worthWaiting(verdict, input))) return verdict;
      }
    } finally {
      this.waiting = false;
    }
  };

  private worthWaiting = async <T>(
    verdict: T,
    input: IProgressionAckWaitInput<T>,
  ): Promise<boolean> => {
    const behind = input.behindOf(verdict);
    if (behind === null || behind.length === 0) return false;
    for (const participantId of behind) {
      if (!(await input.inFlight(participantId))) return false;
    }
    return true;
  };

  /** True when notified before `timeoutMs` passes; false on the timeout. */
  private nextNotification = (timeoutMs: number): Promise<boolean> =>
    new Promise((resolve) => {
      const settle = (notified: boolean): void => {
        clearTimeout(timer);
        this.wakers.delete(wake);
        resolve(notified);
      };
      const wake = (): void => settle(true);
      const timer = setTimeout(() => settle(false), timeoutMs);
      this.wakers.add(wake);
    });
}
