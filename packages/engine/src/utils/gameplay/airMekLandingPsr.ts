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
    createPSRTriggeredEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      session.currentState.phase,
      unitId,
      psr.reason,
      psr.additionalModifier,
      psr.triggerSource,
      unit?.piloting,
      psr.reasonCode,
    ),
  );

  const componentDamage =
    unitState.componentDamage ?? buildDefaultComponentDamageState();
  const result = resolvePSR(
    unit?.piloting ?? 5,
    psr,
    componentDamage,
    unitState.pilotWounds,
    diceRoller,
    {
      ...buildPsrUnitModifierInputs(unitState, unit),
      gyroType: unitState.gyroType ?? unit?.gyroType,
      optionalRules: session.config.optionalRules,
    },
  );

  currentSession = appendEvent(
    currentSession,
    createPSRResolvedEvent(
      currentSession.id,
      currentSession.events.length,
      currentSession.currentState.turn,
      currentSession.currentState.phase,
      unitId,
      result.targetNumber,
      result.roll,
      result.modifiers.reduce((sum, modifier) => sum + modifier.value, 0),
      result.passed,
      result.psr.reason,
      result.psr.reasonCode,
    ),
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
