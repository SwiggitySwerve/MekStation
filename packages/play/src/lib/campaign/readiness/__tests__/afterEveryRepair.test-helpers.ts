import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { applyCompletedRepair } from '@/lib/campaign/repair/repairTicketLifecycle';

/** Every repair the record asks for, done. */
export function afterEveryRepair(
  state: IUnitCombatState,
  limits: IUnitMaxState,
  createdAt: string,
  completedAt: string,
): IUnitCombatState {
  return buildTicketsFromUnitState({
    state,
    maxState: limits,
    matchId: 'match-1',
    createdAt,
  }).reduce(
    (next, ticket) => applyCompletedRepair(next, ticket, limits, completedAt),
    state,
  );
}
