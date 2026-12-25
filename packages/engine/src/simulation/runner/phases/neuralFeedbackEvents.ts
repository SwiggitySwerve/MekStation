import type { resolveDamage } from '@/utils/gameplay/damage';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IUnitGameState,
} from '@/types/gameplay';

import { createGameEvent } from './utils';

/**
 * Emit the implant feedback wounds resolved by `resolveDamage`. The runner's
 * state already holds them, and any wounds the pilot took since.
 */
export function emitNeuralFeedbackPilotEvent(options: {
  events: IGameEvent[];
  gameId: string;
  turn: number;
  attackerId: string;
  targetId: string;
  damageResult: ReturnType<typeof resolveDamage>;
  /** The target now. */
  target: IUnitGameState;
  phase?: GamePhase;
}): void {
  const { events, gameId, turn, attackerId, targetId, damageResult, target } =
    options;

  for (const feedback of [
    ...(damageResult.neuralFeedbackPilotDamage ?? []),
    damageResult.eiFeedbackPilotDamage,
  ]) {
    if (!feedback || feedback.woundsInflicted <= 0) continue;
    events.push(
      createGameEvent(
        gameId,
        events.length,
        GameEventType.PilotHit,
        turn,
        options.phase ?? GamePhase.WeaponAttack,
        {
          unitId: targetId,
          wounds: feedback.woundsInflicted,
          totalWounds: Math.max(feedback.totalWounds, target.pilotWounds),
          source: 'neural_feedback' as const,
          consciousnessCheckRequired: feedback.consciousnessCheckRequired,
          consciousnessCheckPassed: feedback.conscious && target.pilotConscious,
          knockedOutRoles: feedback.knockedOutRoles,
          pilotExtraHits: feedback.pilotExtraHits,
          edgeReroll: feedback.edgeReroll,
          edgeSuperseded: feedback.edgeSuperseded,
          edgeTrigger: feedback.edgeTrigger,
          edgePointsRemaining: feedback.edgePointsRemaining,
        },
        attackerId,
      ),
    );
  }
}
