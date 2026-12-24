/**
 * The status ladder for a unit's recorded end state, shared by the solo
 * review and the victory screen's unit table: destroyed first, then an
 * exit (ejected before retreated), then a crippled platoon or squad, then
 * shutdown. Pure wording; callers
 * decide what to show for a unit with no recorded state.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { getUnitExitReason } from '@/utils/gameplay/unitOperability';

export type UnitStatusKind =
  | 'destroyed'
  | 'ejected'
  | 'retreated'
  | 'crippled'
  | 'shutdown'
  | 'operational';

export function unitStatusKind(
  state: Pick<
    IUnitGameState,
    'destroyed' | 'hasEjected' | 'hasRetreated' | 'shutdown' | 'combatState'
  >,
): UnitStatusKind {
  if (state.destroyed) return 'destroyed';
  const exit = getUnitExitReason(state);
  if (exit !== null) return exit;
  // The crippled rule reads only `combatState` for a platoon or squad.
  if (
    infantryKind({ combatStateKind: state.combatState?.kind }) &&
    isUnitCrippled(state as IUnitGameState)
  )
    return 'crippled';
  return state.shutdown ? 'shutdown' : 'operational';
}

export const UNIT_STATUS_LABEL: Record<UnitStatusKind, string> = {
  destroyed: 'Destroyed',
  ejected: 'Ejected',
  retreated: 'Retreated',
  crippled: 'Crippled',
  shutdown: 'Shutdown',
  operational: 'Operational',
};

export const UNIT_STATUS_TONE: Record<UnitStatusKind, string> = {
  destroyed: 'text-red-400',
  ejected: 'text-amber-400',
  retreated: 'text-amber-400',
  crippled: 'text-orange-400',
  shutdown: 'text-amber-400',
  operational: 'text-emerald-400',
};
