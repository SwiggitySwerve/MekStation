/**
 * Records a local battle's consumed random on its own events, so a reload
 * resumes both streams where the log stops (see recoverLocalBattleRandom).
 * Only GameEngine's local sessions and their browser recoveries own one:
 * hosted, solo and scratch sessions are stamped by their own capture.
 * @spec openspec/specs/game-session-management/spec.md
 */
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { SeededD6Roller, type SeededRandom } from '@/simulation/core';
import { recoverLocalBattleRandom } from '@/simulation/core/recoverLocalBattleRandom';
import {
  LocalEventBatchLog,
  type TakeLocalDraws,
} from '@/utils/gameplay/gameSessionEvents';

export interface ILocalRandomCheckpoint {
  readonly dice: number;
  readonly pending: number;
}

export class LocalRandomRecorder {
  readonly d6Roller: D6Roller;
  private pending: number[] = [];
  private readonly log = new LocalEventBatchLog();

  constructor(
    private readonly ai: SeededRandom,
    private readonly dice: SeededRandom,
  ) {
    const roller = new SeededD6Roller(dice);
    this.d6Roller = () => {
      const roll = roller.rollD6();
      this.pending.push(roll);
      return roll;
    };
  }

  /** Continue a verified local log; refuses what it cannot verify. */
  static resume(session: IGameSession): {
    readonly recorder: LocalRandomRecorder;
    readonly random: SeededRandom;
  } {
    const { random, dice } = recoverLocalBattleRandom(session);
    return {
      random,
      recorder: new LocalRandomRecorder(random, dice),
    };
  }

  checkpoint(): ILocalRandomCheckpoint {
    return { dice: this.dice.snapshot(), pending: this.pending.length };
  }

  rollback(checkpoint: ILocalRandomCheckpoint): void {
    this.dice.restore(checkpoint.dice);
    this.pending.length = checkpoint.pending;
  }

  // Only consume pending dice once the event-log owner finds a stampable
  // batch. A game event may already contain its own rolls.
  private readonly takeDraws: TakeLocalDraws = () => {
    const rolls = this.pending;
    if (rolls.length > 0) this.pending = [];
    return {
      aiDraws: this.ai.drawCount(),
      diceDraws: this.dice.drawCount(),
      rolls,
    };
  };

  adopt(
    previous: IGameSession,
    next: IGameSession,
    stamp: boolean,
  ): IGameSession {
    return this.log.adoptLocalBatch(
      previous,
      next,
      stamp ? this.takeDraws : undefined,
    );
  }
}
