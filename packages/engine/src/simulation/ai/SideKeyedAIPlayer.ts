/**
 * SideKeyedAIPlayer — per-side AI dispatch wrapper.
 *
 * Phase 5 additive extension: wraps two `IAIPlayer` instances and routes
 * decisions to the correct player based on the unit's side. The dispatch
 * key is the `unitId` prefix ("player-" vs "opponent-") because the current
 * `IAIUnitState` interface does not carry an explicit side field.
 *
 * This wrapper is additive — it does NOT modify `SimulationRunner`,
 * `BotPlayer`, or any Phase 1-4 file.
 *
 * Usage (Phase 5 CLI runner):
 *
 *   const factory: AIPlayerFactory = (random, _behavior) =>
 *     new SideKeyedAIPlayer(
 *       variantA(random, getBehaviorVariant(config.sideA.aiVariant)),
 *       variantB(random, getBehaviorVariant(config.sideB.aiVariant)),
 *     );
 *
 * @design D12 sketch — side-keyed factory; Phase 5 additive, preserves Phase 3
 * single-factory backward compat.
 */

import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import type {
  IAIPlayer,
  IAttackEvent,
  IMovementEvent,
  IPhysicalAttackEvent,
  IRetreatCandidate,
  IRetreatEvent,
} from './IAIPlayer';
import type { IAIUnitState, IWeapon } from './types';

/**
 * Dispatch incoming unit decisions to playerA (for "player-*" units) or
 * playerB (for "opponent-*" units). The prefix check mirrors the ID format
 * written by `createSideUnits` in SimulationRunnerState.ts.
 *
 * For any unitId that does not start with "player-" or "opponent-", decisions
 * fall back to `playerA` so behavior is defined even in unexpected states.
 */
export class SideKeyedAIPlayer implements IAIPlayer {
  constructor(
    /** AI player for the player ("player-*") side */
    private readonly playerA: IAIPlayer,
    /** AI player for the opponent ("opponent-*") side */
    private readonly playerB: IAIPlayer,
  ) {}

  /**
   * Route retreat evaluation to the correct side-specific AI player.
   */
  evaluateRetreat(
    unit: IRetreatCandidate,
    log: Pick<ICombatLog, 'config' | 'currentState'>,
  ): IRetreatEvent | null {
    return this.pick(unit).evaluateRetreat(unit, log);
  }

  /** Route movement decision to the correct side-specific AI player. */
  playMovementPhase(
    ...args: Parameters<IAIPlayer['playMovementPhase']>
  ): IMovementEvent | null {
    return this.pick(args[0]).playMovementPhase(...args);
  }

  /**
   * Route attack decision to the correct side-specific AI player.
   */
  playAttackPhase(
    ...args: Parameters<IAIPlayer['playAttackPhase']>
  ): IAttackEvent | null {
    return this.pick(args[0]).playAttackPhase(...args);
  }

  /**
   * Route physical-attack decision to the correct side-specific AI player.
   */
  playPhysicalAttackPhase(
    ...args: Parameters<IAIPlayer['playPhysicalAttackPhase']>
  ): IPhysicalAttackEvent | null {
    return this.pick(args[0]).playPhysicalAttackPhase(...args);
  }

  volleyWorth(
    ...args: Parameters<NonNullable<IAIPlayer['volleyWorth']>>
  ): number {
    return this.pick(args[0]).volleyWorth?.(...args) ?? 0;
  }

  withinHeat(
    ...args: Parameters<NonNullable<IAIPlayer['withinHeat']>>
  ): readonly IWeapon[] {
    return this.pick(args[0]).withinHeat?.(...args) ?? [];
  }

  /**
   * Select the AI player for this unit based on its unitId prefix.
   * "player-*" → playerA, "opponent-*" → playerB, anything else → playerA
   * as a defined fallback.
   */
  private pick(unit: Pick<IAIUnitState, 'unitId'>): IAIPlayer {
    return unit.unitId.startsWith('opponent-') ? this.playerB : this.playerA;
  }
}
