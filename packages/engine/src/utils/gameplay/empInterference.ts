/**
 * What an EMP mine's interference does while `empInterferenceTurns` lasts:
 * the one owner for battles, the simulator, the forecast and the computer.
 */
import type { IUnitGameState } from '@/types/gameplay';
import type { IToHitModifierDetail } from '@/types/gameplay/CombatAttackTypes';

import { tracksHeat } from './damage/plasmaCannon';

const EMP_TO_HIT_PENALTY = 2;
const EMP_HEAT_PER_TURN = 5;

function interfered(
  unit: Pick<IUnitGameState, 'empInterferenceTurns'>,
): boolean {
  return (unit.empInterferenceTurns ?? 0) > 0;
}

/**
 * Every kind of unit aims worse under interference
 * (ComputeAttackerToHitMods.java:252-255).
 */
export function empToHitModifiers(
  unit: Pick<IUnitGameState, 'empInterferenceTurns'>,
): readonly IToHitModifierDetail[] {
  return interfered(unit)
    ? [
        {
          name: 'EMP Interference',
          value: EMP_TO_HIT_PENALTY,
          source: 'other',
          description: `EMP mine interference: +${EMP_TO_HIT_PENALTY}`,
        },
      ]
    : [];
}

/**
 * The heat of each Heat Phase under interference, for a 'Mech or aircraft that
 * tracks heat (EMPMineEffectResolver.java:285-289, HeatResolver.java:132-135).
 */
export function empInterferenceHeat(unit: IUnitGameState): number {
  return interfered(unit) && tracksHeat(unit) ? EMP_HEAT_PER_TURN : 0;
}
