import type { D6Roller } from '@/utils/gameplay/hitLocation';

import { GamePhase, IGameEvent, IGameState } from '@/types/gameplay';
import {
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents/statusChecks';
import {
  createStandingUpPSR,
  resolvePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { projectPsrResolutionTarget } from '@/utils/gameplay/pilotingSkillRolls/eventTargets';

import {
  DEFAULT_COMPONENT_DAMAGE,
  DEFAULT_PILOTING,
} from '../SimulationRunnerConstants';

export function resolveRunnerStandUpAttempt(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  d6Roller: D6Roller;
}): IGameState {
  const { currentState, d6Roller, events, gameId, unitId } = options;
  const unit = currentState.units[unitId];
  if (!unit?.prone || unit.destroyed) return currentState;

  const psr = createStandingUpPSR(unitId);
  const phase = currentState.phase ?? GamePhase.Movement;
  events.push(
    createPSRTriggeredEvent(
      gameId,
      events.length,
      currentState.turn,
      phase,
      unitId,
      psr.reason,
      psr.additionalModifier,
      psr.triggerSource,
      unit.piloting ?? DEFAULT_PILOTING,
      psr.reasonCode,
    ),
  );

  const result = resolvePSR(
    unit.piloting ?? DEFAULT_PILOTING,
    psr,
    unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
    unit.pilotWounds,
    d6Roller,
    {
      unitQuirks: unit.unitQuirks ?? [],
      pilotAbilities: unit.abilities ?? [],
      neuralInterfaceActive: unit.neuralInterfaceActive,
      neuralInterfaceMode: unit.neuralInterfaceMode,
      hasDNICockpitMod: unit.hasDNICockpitMod,
      isQuadMek: unit.isQuad ?? false,
      isTripodMek: unit.isTripod,
      destroyedLocations: unit.destroyedLocations,
      unitType: unit.unitType,
    },
  );
  const modifiers = result.modifiers.reduce(
    (total, modifier) => total + modifier.value,
    0,
  );
  events.push(
    createPSRResolvedEvent({
      gameId,
      sequence: events.length,
      turn: currentState.turn,
      phase,
      unitId,
      ...projectPsrResolutionTarget(result),
      roll: result.roll,
      modifiers,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
    }),
  );

  if (result.passed) {
    events.push(
      createUnitStoodEvent(
        gameId,
        events.length,
        currentState.turn,
        phase,
        unitId,
        result.roll,
        result.targetNumber,
      ),
    );
  }

  return {
    ...currentState,
    units: {
      ...currentState.units,
      [unitId]: {
        ...unit,
        prone: result.passed ? false : unit.prone,
        pendingPSRs: [],
      },
    },
  };
}
