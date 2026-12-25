import type { AerospaceAttackDirection } from './state';

/** The hit location of a target that takes hits as an aircraft does. */
import { hasSmallCraftUnitType as targetIsSmallCraft } from '../../../types/unit/AerospaceInterfaces';
import { UnitType } from '../../../types/unit/BattleMechInterfaces';
import {
  determineAerospaceHitLocation,
  type IAerospaceHitLocation,
  type IDetermineAerospaceHitLocationOptions,
} from './hitLocation';

export { targetIsSmallCraft };

function isAerospaceTarget(unit: { readonly unitType: UnitType }): boolean {
  return (
    unit.unitType === UnitType.AEROSPACE ||
    unit.unitType === UnitType.CONVENTIONAL_FIGHTER ||
    targetIsSmallCraft(unit)
  );
}

interface IDispatchHitLocationParams {
  readonly target: {
    readonly unitType: UnitType;
    readonly isSpheroid?: boolean;
  };
  readonly direction: AerospaceAttackDirection;
  readonly options?: IDetermineAerospaceHitLocationOptions;
}

/** The location hit, or null for a target that is no aircraft. */
export function dispatchHitLocation(
  params: IDispatchHitLocationParams,
): IAerospaceHitLocation | null {
  if (!isAerospaceTarget(params.target)) return null;
  return determineAerospaceHitLocation(params.direction, {
    ...params.options,
    isSmallCraft: targetIsSmallCraft(params.target),
    isSpheroid: params.target.isSpheroid,
  });
}
