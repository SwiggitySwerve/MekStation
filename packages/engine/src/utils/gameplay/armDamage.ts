import type { IActuatorDamage, IUnitGameState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { normalizeWeaponMountLocation } from './hullDownRestrictions';

type Arm = 'left_arm' | 'right_arm';

const ARM_OF: Readonly<Partial<Record<string, Arm>>> = {
  left_arm: 'left_arm',
  left_torso: 'left_arm',
  right_arm: 'right_arm',
  right_torso: 'right_arm',
};

/**
 * The arm damage each weapon fires with: only a weapon in the damaged arm, or
 * one split between that arm and its side torso (MegaMek 48fcb2f64
 * Compute.java:2551-2587). `undefined` when no arm actuator is destroyed.
 */
export function armDamageByWeapon(
  unit: Pick<
    IUnitGameState,
    'componentDamage' | 'criticalSlotManifest' | 'weaponLocationById'
  >,
  weapon?: { readonly id: string; readonly location?: string },
): Readonly<Record<string, IActuatorDamage>> | undefined {
  const inArm = (arm: Arm): IActuatorDamage | undefined => {
    const hit = unit.componentDamage?.actuatorsByLocation?.[arm];
    const damage = {
      shoulderDestroyed: hit?.[ActuatorType.SHOULDER] ?? false,
      upperArmDestroyed: hit?.[ActuatorType.UPPER_ARM] ?? false,
      lowerArmDestroyed: hit?.[ActuatorType.LOWER_ARM] ?? false,
    };
    return Object.values(damage).some(Boolean) ? damage : undefined;
  };
  const damage = {
    left_arm: inArm('left_arm'),
    right_arm: inArm('right_arm'),
  };
  if (!damage.left_arm && !damage.right_arm) return undefined;

  const locations = {
    ...unit.weaponLocationById,
    ...(weapon?.location ? { [weapon.id]: weapon.location } : {}),
  };
  return Object.fromEntries(
    Object.entries(locations).flatMap(([id, stored]) => {
      const location = normalizeWeaponMountLocation(stored) ?? '';
      const arm = ARM_OF[location];
      const inTheArm = arm && damage[arm];
      if (!inTheArm) return [];
      return arm === location || isSplitInto(arm, id, unit.criticalSlotManifest)
        ? [[id, inTheArm]]
        : [];
    }),
  );
}

/**
 * Whether a weapon in a side torso has slots in the arm as well. In battles
 * started before those slots named their weapon, they carry only its name.
 */
function isSplitInto(
  arm: Arm,
  weaponId: string,
  manifest: IUnitGameState['criticalSlotManifest'],
): boolean {
  if (!manifest) return false;
  const names = new Set(
    Object.values(manifest)
      .flat()
      .filter((slot) => slot.weaponId === weaponId)
      .map((slot) => slot.componentName),
  );
  return (manifest[arm] ?? []).some(
    (slot) =>
      slot.weaponId === weaponId ||
      (slot.weaponId === undefined && names.has(slot.componentName)),
  );
}
