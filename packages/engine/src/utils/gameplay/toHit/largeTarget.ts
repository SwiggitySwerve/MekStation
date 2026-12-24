import type { IUnitGameState } from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

// The heaviest tonnage below the large support class, by how the vehicle moves
// (EntityWeightClass.java:87-108).
const LARGE_SUPPORT_ABOVE: Readonly<Record<GroundMotionType, number>> = {
  [GroundMotionType.TRACKED]: 100,
  [GroundMotionType.WHEELED]: 80,
  [GroundMotionType.HOVER]: 50,
  [GroundMotionType.VTOL]: 30,
  [GroundMotionType.WIGE]: 80,
  [GroundMotionType.NAVAL]: 300,
  [GroundMotionType.HYDROFOIL]: 300,
  [GroundMotionType.SUBMARINE]: 300,
  [GroundMotionType.RAIL]: 300,
  [GroundMotionType.MAGLEV]: 300,
};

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
    return (
      tonnage >
      (unitType === UnitType.SUPPORT_VEHICLE
        ? LARGE_SUPPORT_ABOVE[combatState.state.motionType]
        : 100)
    );
  }
  if (combatState?.kind === 'proto') return tonnage > 9;
  return (
    combatState === undefined &&
    isBattleMechLikeUnitType(unitType) &&
    tonnage > 100
  );
}
