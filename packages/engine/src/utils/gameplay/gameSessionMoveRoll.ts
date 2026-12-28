import {
  GamePhase,
  type IGameSession,
  type IMovementInterruptedPayload,
  type IPendingPSR,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { createPSRResolvedEvent, createPSRTriggeredEvent } from './gameEvents';
import { createMovementInterruptedEvent } from './gameEvents/movementInterrupted';
import { appendEvent } from './gameSessionEvents';
import { forecastPsrTargetNumber } from './movement/movementCheckForecast';
import { hasPilotingAptitude, rollSkillDice } from './naturalAptitude';
import { projectPsrTriggerTarget } from './pilotingSkillRolls/eventTargets';

/** Append the event that cuts the declared move short. */
export function appendMovementInterrupted(
  session: IGameSession,
  payload: IMovementInterruptedPayload,
): IGameSession {
  return appendEvent(
    session,
    createMovementInterruptedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      payload,
    }),
  );
}

/** The trigger and the result of one roll, neither of which drops a unit. */
export function appendRoll(
  session: IGameSession,
  unitId: string,
  psr: IPendingPSR,
  d6Roller: D6Roller,
  phase = GamePhase.Movement,
): {
  readonly session: IGameSession;
  readonly passed: boolean;
  readonly margin: number;
} {
  const state = session.currentState.units[unitId]!;
  const unit = session.units?.find((entry) => entry.id === unitId);
  const piloting = state.piloting ?? unit?.piloting;
  const targetNumber = forecastPsrTargetNumber(psr, {
    state,
    unit,
    optionalRules: session.config.optionalRules,
    // Neither a driving roll nor one for a wall reads the ground here.
    ground: null,
  });
  const { turn } = session.currentState;
  const same = {
    gameId: session.id,
    turn,
    phase,
    unitId,
    reason: psr.reason,
    reasonCode: psr.reasonCode,
  };
  const triggered = appendEvent(
    session,
    createPSRTriggeredEvent({
      ...same,
      sequence: session.events.length,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: piloting,
      ...projectPsrTriggerTarget(psr),
    }),
  );
  const roll =
    targetNumber === undefined
      ? 0
      : rollSkillDice(d6Roller, hasPilotingAptitude(state.abilities)).total;
  const passed = targetNumber !== undefined && roll >= targetNumber;
  const common = { ...same, sequence: triggered.events.length, roll };
  const resolved = appendEvent(
    triggered,
    createPSRResolvedEvent(
      targetNumber === undefined
        ? { ...common, automaticFailure: true, modifiers: 0, passed: false }
        : {
            ...common,
            targetNumber,
            modifiers: targetNumber - (piloting ?? 5),
            passed,
          },
    ),
  );
  return {
    session: resolved,
    passed,
    margin:
      targetNumber === undefined
        ? Number.MAX_SAFE_INTEGER
        : targetNumber - roll,
  };
}
