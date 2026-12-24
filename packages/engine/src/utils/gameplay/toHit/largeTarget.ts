import type { IUnitGameState } from '@/types/gameplay';

import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getVehicleWeightClass } from '@/utils/construction/vehicle/weightClass';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

/**
 * Whether the unit's weight class is superheavy or large support: a 'Mech or
 * other vehicle over 100 tons, a ProtoMech over 9, or a support vehicle over
 * its motion type's limit (TWRulesTarget.java:63-68,
 * EntityWeightClass.java:277-400). Total Warfare uses it for shooting only
 * (PhysicalAttackAction.java:214-220).
 */
export function isLargeTarget(
  unit: Pick<IUnitGameState, 'combatState' | 'tonnage' | 'unitType'>,
): boolean {
  const { combatState, tonnage, unitType } = unit;
  if (tonnage === undefined) return false;
  if (combatState?.kind === 'vehicle') {
    const weightClass = getVehicleWeightClass(
      tonnage,
      unitType ?? UnitType.VEHICLE,
      combatState.state.motionType,
    );
    return (
      weightClass === WeightClass.SUPERHEAVY ||
      weightClass === WeightClass.LARGE_SUPPORT
    );
  }
  if (combatState?.kind === 'proto') return tonnage > 9;
  return (
    combatState === undefined &&
    isBattleMechLikeUnitType(unitType) &&
    tonnage > 100
  );
}
