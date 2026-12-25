import type { IGameSession, IHexGrid } from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import { buildDefaultComponentDamageState } from './componentDamage';
import { type D6Roller, defaultD6Roller } from './diceTypes';
import { createPSRResolvedEvent, createPSRTriggeredEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import {
  createStuckRecoveryPSR,
  rollStuckRecoveryPSR,
  stuckUnitIdsForRecovery,
} from './movement/stuckRecovery';

/**
 * Session adapter for the shared movement-start recovery roll (MegaMek
 * 48fcb2f64 TWPhasePreparationManager L241, TWGameManager.doTryUnstuck
 * L31368-L31419). Call it right after the session advances into Movement,
 * before any unit moves. Each stuck unit that can act appends a `swamp_unstuck`
 * `PSRTriggered` and its `PSRResolved`; the reducer frees the unit on a pass
 * and leaves it stuck, with no fall, on a failure. With no stuck unit nothing
 * is appended and no die is drawn.
 */
export function rollSessionStuckRecovery(
  session: IGameSession,
  grid: IHexGrid | undefined,
  d6Roller: D6Roller = defaultD6Roller,
): IGameSession {
  let next = session;
  for (const unitId of stuckUnitIdsForRecovery(session.currentState.units)) {
    const gameUnit = next.units.find((entry) => entry.id === unitId);
    if (!gameUnit) continue;
    const unit = entryAt(next.currentState.units, unitId);
    const piloting = unit.piloting ?? gameUnit.piloting;
    const { turn } = next.currentState;
    const psr = createStuckRecoveryPSR(grid, unitId, unit);

    next = appendEvent(
      next,
      createPSRTriggeredEvent({
        gameId: next.id,
        sequence: next.events.length,
        turn,
        phase: GamePhase.Movement,
        unitId,
        reason: psr.reason,
        additionalModifier: psr.additionalModifier,
        triggerSource: psr.triggerSource,
        basePilotingSkill: piloting,
        reasonCode: psr.reasonCode,
      }),
    );

    const result = rollStuckRecoveryPSR({
      unit,
      psr,
      piloting,
      componentDamage:
        unit.componentDamage ?? buildDefaultComponentDamageState(),
      d6Roller,
      grid,
      optionalRules: next.config.optionalRules,
    });
    next = appendEvent(
      next,
      createPSRResolvedEvent({
        gameId: next.id,
        sequence: next.events.length,
        turn,
        phase: GamePhase.Movement,
        unitId,
        targetNumber: result.targetNumber,
        roll: result.roll,
        modifiers: result.modifiers.reduce(
          (total, modifier) => total + modifier.value,
          0,
        ),
        passed: result.passed,
        reason: psr.reason,
        reasonCode: psr.reasonCode,
      }),
    );
  }
  return next;
}
