/**
 * The one reading of a 'Mech's arm shields in battle: which it carries, what
 * each still stops, and what it costs. Under Total Warfare (MegaMek
 * 48fcb2f64a1b). Battle Value has its own rules for them.
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { normalizeWeaponMountLocation } from './hullDownRestrictions';
import { withWalkMP } from './movement/movementCapability';
import { slotKey } from './physicalAttacks/carriedWeapons';

export type ShieldArm = 'left_arm' | 'right_arm';

export type ShieldSize = 'small' | 'medium' | 'large';

/** What a whole shield stops of each hit, and in all (MiscType.java:4171-4238). */
export const SHIELD_VALUES: Readonly<
  Record<ShieldSize, { readonly absorption: number; readonly capacity: number }>
> = {
  small: { absorption: 3, capacity: 11 },
  medium: { absorption: 5, capacity: 18 },
  large: { absorption: 7, capacity: 25 },
};

export interface IArmShield {
  readonly arm: ShieldArm;
  readonly size: ShieldSize;
  /** Its slots a critical hit has taken, and how many are left in place. */
  readonly damagedSlots: number;
  readonly standingSlots: number;
}

type ShieldedUnit = Pick<
  IUnitGameState,
  'criticalSlotManifest' | 'destroyedLocations' | 'componentDamage'
>;

const SIZE_BY_SLOT_NAME: Readonly<Record<string, ShieldSize>> = {
  smallshield: 'small',
  mediumshield: 'medium',
  largeshield: 'large',
};

export function armShields(unit: ShieldedUnit): readonly IArmShield[] {
  return (['left_arm', 'right_arm'] as const).flatMap((arm): IArmShield[] => {
    const slots = (unit.criticalSlotManifest?.[arm] ?? []).filter(
      (slot) => SIZE_BY_SLOT_NAME[slotKey(slot.componentName)],
    );
    if (slots.length === 0) return [];
    const damaged = slots.filter((slot) => slot.destroyed || slot.breached);
    return [
      {
        arm,
        size: SIZE_BY_SLOT_NAME[slotKey(slots[0].componentName)],
        damagedSlots: damaged.length,
        standingSlots: (unit.destroyedLocations ?? []).includes(arm)
          ? 0
          : slots.filter((slot) => !slot.destroyed && !slot.missing).length,
      },
    ];
  });
}

/**
 * The damage a shield can still take: 5 less for each damaged shield slot, 2
 * for the shoulder and 1 for each other actuator of its arm, less what it has
 * taken (MiscMounted.java:196-247).
 */
export function shieldCapacity(unit: ShieldedUnit, shield: IArmShield): number {
  if (shield.standingSlots === 0) return 0;
  return Math.max(
    0,
    SHIELD_VALUES[shield.size].capacity -
      5 * shield.damagedSlots -
      actuatorPenalty(unit, shield.arm),
  );
}

function actuatorPenalty(unit: ShieldedUnit, arm: ShieldArm): number {
  const hit = unit.componentDamage?.actuatorsByLocation?.[arm];
  return (
    (hit?.[ActuatorType.SHOULDER] ? 2 : 0) +
    [ActuatorType.UPPER_ARM, ActuatorType.LOWER_ARM, ActuatorType.HAND].filter(
      (actuator) => hit?.[actuator],
    ).length
  );
}

/**
 * Walking and jumping MP with the shields carried: each medium or large one
 * costs 1 walking MP, each medium one 1 jumping MP, and a large one stops all
 * jumping (BipedMek.java:154-161, Mek.java:1839-1865). A shield with every
 * slot destroyed no longer hinders (MekWithArms.java:125-147). Recorded on the
 * capability, so resolving it again takes nothing more off.
 */
export function withShields(
  unit: ShieldedUnit,
  capability: IMovementCapability,
): IMovementCapability {
  if (capability.shieldsApplied) return capability;
  const shields = armShields(unit);
  const hinders = shields.some((shield) => shield.standingSlots > 0);
  const count = (size: ShieldSize) =>
    shields.filter((shield) => shield.size === size).length;
  const [medium, large] = [count('medium'), count('large')];
  if (medium + large === 0) return capability;
  const walk = hinders
    ? withWalkMP(capability, Math.max(0, capability.walkMP - medium - large))
    : capability;
  return {
    ...walk,
    jumpMP: hinders && large > 0 ? 0 : Math.max(0, capability.jumpMP - medium),
    shieldsApplied: true,
  };
}

/**
 * The to-hit cost of each weapon mounted in an arm with a shield that still has
 * capacity: +1 (TWRulesPhysical.java:76-83, MekWithArms.java:365-405).
 * `undefined` when none costs anything.
 */
export function shieldToHitByWeapon(
  unit: ShieldedUnit & Pick<IUnitGameState, 'weaponLocationById'>,
  weapon?: { readonly id: string; readonly location?: string },
): Readonly<Record<string, number>> | undefined {
  const arms = new Set<string>(
    armShields(unit)
      .filter((shield) => shieldCapacity(unit, shield) > 0)
      .map((shield) => shield.arm),
  );
  if (arms.size === 0) return undefined;
  const locations = {
    ...unit.weaponLocationById,
    ...(weapon?.location ? { [weapon.id]: weapon.location } : {}),
  };
  return Object.fromEntries(
    Object.entries(locations).flatMap(([id, stored]) =>
      arms.has(normalizeWeaponMountLocation(stored) ?? '') ? [[id, 1]] : [],
    ),
  );
}
