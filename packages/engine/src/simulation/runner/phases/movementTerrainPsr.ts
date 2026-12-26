import {
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type MovementType,
  type MovementMotiveMode,
  type MovementUnitHeightProfile,
} from '@/types/gameplay';
import {
  createPSRTriggeredEvent,
  createUnitStuckEvent,
} from '@/utils/gameplay/gameEvents/statusChecks';
import {
  planMovementTerrainEffects,
  type MovementTerrainEffect,
  type TerrainBearingMovementStep,
} from '@/utils/gameplay/movement/terrainPsrTriggers';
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
  grid: IHexGrid;
  unitId: string;
  movementType: MovementType;
  movementMode?: MovementMotiveMode;
  unitHeightProfile?: MovementUnitHeightProfile;
  convertingNow?: boolean;
  optionalRules?: readonly string[];
  steps: readonly TerrainBearingMovementStep[];
  /** Effects already planned; the checks rolled on the way are not in them. */
  planned?: readonly MovementTerrainEffect[];
}): IGameState {
  const {
    convertingNow,
    events,
    gameId,
    grid,
    movementMode,
    movementType,
    steps,
    unitHeightProfile,
    unitId,
  } = options;
  let currentState = options.currentState;
  const effects =
    options.planned ??
    planMovementTerrainEffects({
      grid,
      unitId,
      unit: currentState.units[unitId],
      movementType,
      movementMode,
      unitHeightProfile,
      convertingNow,
      optionalRules: options.optionalRules,
      steps,
    });

  for (const effect of effects) {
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
