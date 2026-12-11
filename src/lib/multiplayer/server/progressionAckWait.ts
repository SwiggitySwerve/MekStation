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
  /** Counts notifications, so a judgement can tell one landed during it. */
  private notifications = 0;
  private readonly wakers = new Set<() => void>();

  /**
   * An acknowledgement was recorded, or a connection went away: the
   * waiting command, if any, evaluates again now.
   */
  notify = (): void => {
    this.notifications += 1;
    for (const wake of Array.from(this.wakers)) wake();
  };

  /** Evaluate, waiting on in-flight acknowledgements as described above. */
  evaluate = async <T>(input: IProgressionAckWaitInput<T>): Promise<T> => {
    let deadline: number | null = null;
    try {
      for (;;) {
        const seen = this.notifications;
        const verdict = await input.evaluate();
        const worth = await this.worthWaiting(verdict, input);
        // A notification during the judgement may have cleared a behind
        // participant (whose ACK then reads as not in flight): judge again
        // rather than answer, or wait on, a verdict it made stale.
        if (deadline !== null && Date.now() >= deadline) return verdict;
        if (this.notifications !== seen && isBehind(verdict, input)) continue;
        if (!worth) return verdict;
        if (deadline === null) {
          // Taken in the same synchronous span as the check: one waiter.
          if (this.waiting) return verdict;
          this.waiting = true;
          deadline = Date.now() + PROGRESSION_ACK_WAIT_MS;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0 || !(await this.nextNotification(remaining))) {
          return verdict;
        }
      }
    } finally {
      if (deadline !== null) this.waiting = false;
    }
  };

  private worthWaiting = async <T>(
    verdict: T,
    input: IProgressionAckWaitInput<T>,
  ): Promise<boolean> => {
    if (!isBehind(verdict, input)) return false;
    for (const participantId of input.behindOf(verdict) ?? []) {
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

function isBehind<T>(verdict: T, input: IProgressionAckWaitInput<T>): boolean {
  const behind = input.behindOf(verdict);
  return behind !== null && behind.length > 0;
}
