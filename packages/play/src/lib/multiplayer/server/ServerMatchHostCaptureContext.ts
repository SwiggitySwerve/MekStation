import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

export interface IServerMatchHostCaptureContext {
  /** Returns an idempotent rollback for the entropy drawn by this tick. */
  readonly installFreshCapture: () => () => void;
  readonly drainNewEvents: () => readonly IGameEvent[];
  readonly stampRollsOnNewEvents: (
    events: readonly IGameEvent[],
  ) => readonly IGameEvent[];
}
