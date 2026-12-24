import type { IGameEvent, IGameState } from '@/types/gameplay';

/**
 * What an order is checked against and recorded from: the battle's id, state and
 * events. A session is one; the simulator builds one from its own.
 */
export interface IOrderLog {
  readonly id: string;
  readonly currentState: IGameState;
  readonly events: readonly IGameEvent[];
}
