import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { createRetreatTriggeredEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';

import { canUnitAct } from './GameEngine.phaseGuards';

/**
 * The log with a `RetreatTriggered` event for each of the units that can act
 * and that the computer now withdraws.
 */
export function withRetreats<Log extends ICombatLog>(
  log: Log,
  botPlayer: Pick<IAIPlayer, 'evaluateRetreat'>,
  unitIds: readonly string[] = Object.keys(log.currentState.units),
): Log {
  let updated = log;
  for (const unitId of unitIds) {
    const unit = updated.currentState.units[unitId];
    if (!unit || !canUnitAct(unit)) continue;
    const order = botPlayer.evaluateRetreat(
      {
        unitId,
        position: unit.position,
        destroyed: unit.destroyed,
        // Forced withdrawal has already turned it to an edge.
        isRetreating: unit.isRetreating || unit.isWithdrawing,
      },
      updated,
    );
    if (!order) continue;
    const { edge, reason } = order.payload;
    const { turn, phase } = updated.currentState;
    updated = appendEvent(
      updated,
      createRetreatTriggeredEvent(
        updated.id,
        updated.events.length,
        turn,
        phase,
        unitId,
        edge,
        reason,
      ),
    );
  }
  return updated;
}
