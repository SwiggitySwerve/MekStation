import type {
  CommandAvailability,
  GamePhase,
  ICommandCommitResult,
  ITacticalCommandContext,
} from '@/types/gameplay';

import { GAME_PHASE_ORDER } from '@/types/gameplay';

export const ALL_GAME_PHASES: readonly GamePhase[] = GAME_PHASE_ORDER;

const AVAILABLE: CommandAvailability = { available: true };

export function alwaysAvailable(): CommandAvailability {
  return AVAILABLE;
}

export function canActAvailability(
  ctx: Pick<ITacticalCommandContext, 'canAct'>,
): CommandAvailability {
  if (!ctx.canAct) return { available: false, reason: 'Not your turn.' };
  return AVAILABLE;
}

export function activeUnitTurnAvailability(
  ctx: Pick<ITacticalCommandContext, 'activeUnitId' | 'canAct'>,
): CommandAvailability {
  if (!ctx.activeUnitId) {
    return { available: false, reason: 'No unit is active.' };
  }
  return canActAvailability(ctx);
}

/** Whether an active unit that may act has an enemy selected. */
export function requireActiveAndTarget(
  ctx: Pick<
    ITacticalCommandContext,
    'activeUnitId' | 'canAct' | 'targetUnitId'
  >,
): CommandAvailability {
  const turn = activeUnitTurnAvailability(ctx);
  if (!turn.available) return turn;
  if (!ctx.targetUnitId) {
    return { available: false, reason: 'Choose a target first.' };
  }
  return AVAILABLE;
}

export function commitStaticAction(
  actionId: string,
  payload: ICommandCommitResult['payload'] = {},
): (ctx: ITacticalCommandContext) => ICommandCommitResult {
  return () => ({ actionId, payload });
}
