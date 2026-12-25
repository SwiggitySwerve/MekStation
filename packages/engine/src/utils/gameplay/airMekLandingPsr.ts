import type { IRuntimeMovementStateChangedPayload } from '@/types/gameplay/GameSessionMovementEvents';
import type { IGameSession } from '@/types/gameplay/GameSessionStateTypes';

import type { D6Roller } from './diceTypes';

import { buildDefaultComponentDamageState } from './componentDamage';
import { createPSRResolvedEvent, createPSRTriggeredEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { defaultD6Roller } from './hitLocation';
import { createAirMekLandingPSR, resolvePSR } from './pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from './pilotingSkillRolls/unitModifierInputs';
import { appendUnitFall } from './unitFall';

export function applyAirMekLandingControlPSR(
  session: IGameSession,
  unitId: string,
  patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
  diceRoller: D6Roller = defaultD6Roller,
  unitTonnage?: number,
): IGameSession {
  if (patch.lamAirMekLandingControlRequired !== true) return session;

  const unitState = session.currentState.units[unitId];
  if (!unitState || unitState.destroyed || !unitState.pilotConscious) {
    return session;
  }

  const unit = session.units.find((entry) => entry.id === unitId);
  const psr = createAirMekLandingPSR(
    unitId,
    patch.lamAirMekLandingControlModifier ?? 0,
  );

  let currentSession = appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      unitId,
      reason: psr.reason,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: unit?.piloting,
      reasonCode: psr.reasonCode,
    }),
  );

  const componentDamage =
    unitState.componentDamage ?? buildDefaultComponentDamageState();
  const result = resolvePSR({
    pilotingSkill: unit?.piloting ?? 5,
    psr,
    componentDamage,
    pilotWounds: unitState.pilotWounds,
    diceRoller,
    ...buildPsrUnitModifierInputs(unitState, unit),
    gyroType: unitState.gyroType ?? unit?.gyroType,
    optionalRules: session.config.optionalRules,
  });

  currentSession = appendEvent(
    currentSession,
    createPSRResolvedEvent({
      gameId: currentSession.id,
      sequence: currentSession.events.length,
      turn: currentSession.currentState.turn,
      phase: currentSession.currentState.phase,
      unitId,
      targetNumber: result.targetNumber,
      roll: result.roll,
      modifiers: result.modifiers.reduce(
        (sum, modifier) => sum + modifier.value,
        0,
      ),
      passed: result.passed,
      reason: result.psr.reason,
      reasonCode: result.psr.reasonCode,
    }),
  );

  if (result.passed) {
    return currentSession;
  }

  return appendUnitFall(currentSession, {
    unitId,
    pilotingTarget: result.targetNumber,
    drop: { height: landingFallHeight(patch) },
    d6Roller: diceRoller,
    tonnage: unitTonnage,
    location: `${unitState.position.q},${unitState.position.r}`,
    reason: psr.reason,
    reasonCode: psr.reasonCode,
  });
}

function landingFallHeight(
  patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
): number {
  const height = patch.lamAirMekLandingControlFallHeight;
  if (height === undefined || !Number.isFinite(height)) return 1;
  return Math.max(0, Math.floor(height));
}
