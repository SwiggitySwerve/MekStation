import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { UnitExitReason } from '@/utils/gameplay/unitOperability';

import {
  GameEventType,
  type GameSide,
  type IUnitRetreatedPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { isSmallUnitRecord } from '@/utils/gameplay/infantry/smallUnitLocations';

/**
 * How a unit left the battle, for any stored outcome.
 *
 * 1. `delta.exitReason`, when the outcome carries it.
 * 2. Otherwise the first exit event for the unit in `report.log` (the full
 *    session log every outcome persists). A `UnitDestroyed` that comes
 *    first wins and means no exit, matching the reducer's once-only latch.
 * 3. Otherwise null: the unit stayed, or the log is empty.
 */
export function readDeltaExitReason(
  outcome: Pick<ICombatOutcome, 'report'>,
  delta: IUnitCombatDelta,
): UnitExitReason | null {
  if (delta.exitReason !== undefined) return delta.exitReason;
  for (const event of outcome.report.log) {
    const unitId = (event.payload as { readonly unitId?: unknown } | null)
      ?.unitId;
    if (unitId !== delta.unitId) continue;
    switch (event.type) {
      case GameEventType.UnitDestroyed:
        return null;
      case GameEventType.UnitEjected:
        return 'ejected';
      case GameEventType.UnitRetreated:
        return (event.payload as IUnitRetreatedPayload).capturedBy === undefined
          ? 'retreated'
          : 'captured';
      default:
        break;
    }
  }
  return null;
}

/**
 * Whether `side` may salvage this unit, by MekHQ e7adc2c6f
 * `ResolveScenarioTracker.java`. Only the side that holds the field takes
 * salvage: the winner, as a scenario's battlefield control is VICTOR unless it
 * says otherwise (ScenarioTemplate.java:86). It takes every enemy unit
 * still on the field, in any condition (468-499), and every wreck, which
 * includes a unit its pilot ejected from (658-680). It never takes one that
 * retreated (568-608).
 *
 * Our own rules: a platoon or squad that still stands is people, not a wreck,
 * and a unit that never reached the battle is not there to be taken.
 */
export function isSalvageFor(
  side: GameSide,
  outcome: Pick<ICombatOutcome, 'report'>,
  delta: IUnitCombatDelta,
): boolean {
  if (delta.side === side || outcome.report.winner !== side) return false;
  if (delta.neverArrived) return false;
  if (readDeltaExitReason(outcome, delta) === 'retreated') return false;
  return !isSmallUnitRecord(delta.internalsRemaining) || delta.destroyed;
}
