import type { IUnitGameState } from '@/types/gameplay';

import type { IGroundedDropshipIncomingDirectionInput } from './groundedDropshipHit';
import type { IAerospaceCombatState } from './state';

import { isRepresentedAerospaceAirborne } from '../combatAirborne';
import { isUnitActiveOnMap } from '../lineOfSight.occupied';
import { isDropShipUnit } from '../lineOfSight.terrain';
import { resolveDropshipIsSpheroid } from './groundedDropshipHit';

/** The sight footprint alone cannot establish the hull shape or side armor. */
export function groundedDropshipTarget(
  unit: IUnitGameState | undefined,
):
  | (Pick<
      IGroundedDropshipIncomingDirectionInput,
      'isSpheroid' | 'targetPosition' | 'facing'
    > & { readonly state: IAerospaceCombatState })
  | undefined {
  if (
    !unit ||
    !isDropShipUnit(unit) ||
    !isUnitActiveOnMap(unit) ||
    unit.combatState?.kind !== 'aero' ||
    isRepresentedAerospaceAirborne(unit) !== false
  )
    return undefined;
  const isSpheroid = resolveDropshipIsSpheroid(unit.motionType);
  const state = unit.combatState.state;
  if (
    isSpheroid === undefined ||
    state.armorByArc.leftSide === undefined ||
    state.armorByArc.rightSide === undefined
  )
    return undefined;
  return {
    state,
    isSpheroid,
    targetPosition: unit.position,
    facing: unit.facing,
  };
}
