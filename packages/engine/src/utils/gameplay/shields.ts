/**
 * The one reading of a 'Mech's arm shields in battle: which it carries, what
 * each still stops, and what it costs. Under Total Warfare (MegaMek
 * 48fcb2f64a1b). Battle Value has its own rules for them.
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';
import type { ShieldMode } from '@/types/gameplay/GameSessionStatusEvents';

import { isCriticalSlotRearMarked } from '@/simulation/runner/criticalSlotWeaponIdentity';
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

type ShieldedUnit = Partial<
  Pick<
    IUnitGameState,
    'criticalSlotManifest' | 'destroyedLocations' | 'componentDamage'
  >
>;

/** A shielded unit with what decides whether it can hold its shield up. */
type HoldingUnit = ShieldedUnit &
  Partial<Pick<IUnitGameState, 'shieldModes' | 'shutdown' | 'pilotConscious'>>;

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
 * How a shield that still has capacity is held. A shut down 'Mech or an
 * unconscious pilot holds none (MekWithArms.java:298-405).
 */
export function shieldModeOf(unit: HoldingUnit, arm: ShieldArm): ShieldMode {
  return unit.shutdown || unit.pilotConscious === false
    ? 'none'
    : (unit.shieldModes?.[arm] ?? 'none');
}

function armsHolding(
  unit: HoldingUnit,
  mode: ShieldMode,
): ReadonlySet<ShieldArm> {
  return new Set(
    armShields(unit)
      .filter(
        (shield) =>
          shieldCapacity(unit, shield) > 0 &&
          shieldModeOf(unit, shield.arm) === mode,
      )
      .map((shield) => shield.arm),
  );
}

/** The arms whose shield is raised. */
export function raisedShieldArms(unit: HoldingUnit): readonly ShieldArm[] {
  return Array.from(armsHolding(unit, 'active'));
}

const SIDE_ARM: Readonly<Partial<Record<string, ShieldArm>>> = {
  left_arm: 'left_arm',
  left_torso: 'left_arm',
  left_leg: 'left_arm',
  right_arm: 'right_arm',
  right_torso: 'right_arm',
  right_leg: 'right_arm',
};

/** Whether a weapon faces backwards: its slots carry the "(R)" mark. */
export function isRearMountedWeapon(unit: ShieldedUnit, id: string): boolean {
  return Object.values(unit.criticalSlotManifest ?? {}).some((slots) =>
    slots.some(
      (slot) =>
        slot.weaponId === id && isCriticalSlotRearMarked(slot.componentName),
    ),
  );
}

/**
 * The raised shields that cover a location: its own side's, and either one for
 * the head and the front of the center torso (BipedMek.java:277-291).
 */
export function raisedShieldsCovering(
  unit: HoldingUnit,
  location: string,
  rear = false,
): readonly ShieldArm[] {
  const raised = raisedShieldArms(unit);
  const side = SIDE_ARM[location];
  if (side) return raised.filter((arm) => arm === side);
  if (rear || (location !== 'center_torso' && location !== 'head')) return [];
  // The right arm's goes first (Mek.java:6083-6095).
  return [...raised].sort().reverse();
}

/**
 * The to-hit cost of each weapon a shield is in the way of: +2 for a shield at
 * the side, on its arm and the front of that side torso, and +1 for one held
 * out of the way, on its arm only (TWRulesPhysical.java:76-83,
 * MekWithArms.java:323-405). `undefined` when none costs anything.
 */
export function shieldToHitByWeapon(
  unit: HoldingUnit & Pick<IUnitGameState, 'weaponLocationById'>,
  weapon?: { readonly id: string; readonly location?: string },
): Readonly<Record<string, number>> | undefined {
  const atSide = armsHolding(unit, 'passive');
  const outOfTheWay = armsHolding(unit, 'none');
  if (atSide.size + outOfTheWay.size === 0) return undefined;
  const locations = {
    ...unit.weaponLocationById,
    ...(weapon?.location ? { [weapon.id]: weapon.location } : {}),
  };
  return Object.fromEntries(
    Object.entries(locations).flatMap(([id, stored]) => {
      const location = normalizeWeaponMountLocation(stored) ?? '';
      const rear = isRearMountedWeapon(unit, id);
      const side = location.endsWith('_leg') ? undefined : SIDE_ARM[location];
      if (side && !rear && atSide.has(side)) return [[id, 2]];
      return outOfTheWay.has(location as ShieldArm) ? [[id, 1]] : [];
    }),
  );
}
