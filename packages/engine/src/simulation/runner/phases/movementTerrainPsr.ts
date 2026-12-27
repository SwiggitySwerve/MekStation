import { GamePhase, type IGameEvent, type IGameState } from '@/types/gameplay';
import {
  createPSRTriggeredEvent,
  createUnitStuckEvent,
} from '@/utils/gameplay/gameEvents/statusChecks';
import { type MovementTerrainEffect } from '@/utils/gameplay/movement/terrainPsrTriggers';
import { projectPsrTriggerTarget } from '@/utils/gameplay/pilotingSkillRolls/eventTargets';
import { entryAt } from '@/utils/indexed';

import { queuePendingPSR } from './physicalAttackPsr';

/**
 * Apply the shared movement terrain effects (`planMovementTerrainEffects`) to
 * runner state: queue each PSR for the PSR phase, and mark a BattleMech that
 * jumped into bog-down terrain stuck immediately.
 */
export function queueMovementTerrainPSRs(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  /** Effects already planned; the checks rolled on the way are not in them. */
  planned: readonly MovementTerrainEffect[];
}): IGameState {
  const { events, gameId, unitId } = options;
  let currentState = options.currentState;

  for (const effect of options.planned) {
    // Walls, roofs and ice give way in `walkMovementChecks`, never queued.
    if (
      effect.kind === 'wall' ||
      effect.kind === 'roof' ||
      effect.kind === 'ice'
    )
      continue;
    if (effect.kind === 'stuck') {
      currentState = {
        ...currentState,
        units: {
          ...currentState.units,
          [unitId]: {
            ...entryAt(currentState.units, unitId),
            isStuck: true,
          },
        },
      };
      events.push(
        createUnitStuckEvent(
          gameId,
          events.length,
          currentState.turn,
          GamePhase.Movement,
          unitId,
          effect.reason,
          effect.reasonCode,
        ),
      );
      continue;
    }

    const { psr } = effect;
    currentState = queuePendingPSR(currentState, unitId, psr);
    events.push(
      createPSRTriggeredEvent({
        gameId,
        sequence: events.length,
        turn: currentState.turn,
        phase: GamePhase.Movement,
        unitId,
        reason: psr.reason,
        additionalModifier: psr.additionalModifier,
        triggerSource: psr.triggerSource,
        basePilotingSkill: currentState.units[unitId]?.piloting,
        reasonCode: psr.reasonCode,
        fallDrop: psr.fallDrop,
        ...projectPsrTriggerTarget(psr),
      }),
    );
  }

  return currentState;
}
