import type {
  ICombatLog,
  IUnitGameState,
} from '@/types/gameplay/GameSessionStateTypes';

import { GamePhase } from '@/types/gameplay';

import type { CriticalHitEvent } from './criticalHitResolution/types';
import type { D6Roller } from './diceTypes';
import type { AttackDamageResult } from './gameSessionAttackResolution.damageEvents';

import { resolveNeuralFeedback } from './damage/neuralFeedback';
import { createPilotHitEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';

/**
 * The implant feedback wounds `resolveDamage` rolled. The total counts wounds
 * the pilot took since, as from ammunition the same hit set off.
 */
export function appendNeuralFeedbackEvents<Log extends ICombatLog>(input: {
  readonly session: Log;
  readonly damageResult: AttackDamageResult;
  readonly turn: number;
  readonly targetId: string;
  readonly phase?: GamePhase;
}): Log {
  let session = input.session;
  if (session.currentState.units[input.targetId]?.hasEjected) return session;
  for (const feedback of [
    ...(input.damageResult.neuralFeedbackPilotDamage ?? []),
    input.damageResult.eiFeedbackPilotDamage,
  ]) {
    if (!feedback) continue;
    const pilot = session.currentState.units[input.targetId];
    session = appendEvent(
      session,
      createPilotHitEvent(
        session.id,
        session.events.length,
        input.turn,
        input.phase ?? GamePhase.WeaponAttack,
        input.targetId,
        feedback.woundsInflicted,
        Math.max(
          feedback.totalWounds,
          (pilot?.pilotWounds ?? 0) + feedback.woundsInflicted,
        ),
        'neural_feedback',
        feedback.consciousnessCheckRequired,
        feedback.conscious && pilot?.pilotConscious,
        {
          knockedOutRoles: feedback.knockedOutRoles,
          pilotExtraHits: feedback.pilotExtraHits,
          edgeReroll: feedback.edgeReroll,
          edgeSuperseded: feedback.edgeSuperseded,
          edgeTrigger: feedback.edgeTrigger,
          edgePointsRemaining: feedback.edgePointsRemaining,
        },
      ),
    );
  }
  return session;
}

/**
 * The damage result of a hit whose criticals were rolled after its damage, with
 * the wounds a buffered VDNI passes on for them. `before` is the unit as the hit
 * found it, `now` the unit after the criticals and what they set off.
 */
export function withBufferedFeedback(input: {
  readonly damageResult: AttackDamageResult;
  readonly before: IUnitGameState;
  readonly now: IUnitGameState;
  readonly criticalEvents: readonly CriticalHitEvent[];
  readonly roller: D6Roller;
}): AttackDamageResult {
  const { before, damageResult, now } = input;
  const { state } = damageResult;
  const edge = [state.edgePointsRemaining, now.edgePointsRemaining].filter(
    (points) => points !== undefined,
  );
  const feedback = resolveNeuralFeedback({
    state: {
      ...state,
      // With the wounds an ammunition explosion added since the hit landed.
      pilotWounds: state.pilotWounds + now.pilotWounds - before.pilotWounds,
      pilotConscious: state.pilotConscious && now.pilotConscious !== false,
      crewSeats: now.crewSeats ?? state.crewSeats,
      pilotExtraHits: now.pilotExtraHits,
      // Both sides may have spent Edge; the smaller count is what is left.
      edgePointsRemaining: edge.length ? Math.min(...edge) : undefined,
    },
    locationDamages: [],
    criticalEvents: input.criticalEvents,
    roller: input.roller,
  });
  return feedback.vdni.length
    ? { ...damageResult, neuralFeedbackPilotDamage: feedback.vdni }
    : damageResult;
}
