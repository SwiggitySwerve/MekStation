/**
 * The one reading of a 'Mech's arm shields in battle: which it carries, what
 * each still stops, and what it costs. Under Total Warfare (MegaMek
 * 48fcb2f64a1b). Battle Value has its own rules for them.
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';
import type { ShieldMode } from '@/types/gameplay/GameSessionStatusEvents';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { entryAt } from '@/utils/indexed';

import { usesCoreShieldBlows } from './coreRules';
import { isCriticalSlotRearMarked } from './criticalSlotMarkers';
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
    | 'criticalSlotManifest'
    | 'destroyedLocations'
    | 'componentDamage'
    | 'shieldDamage'
  >
>;

/** What one shield took of one hit. */
export interface IShieldAbsorption {
  readonly arm: ShieldArm;
  readonly absorbed: number;
}

/** A shielded unit with what decides whether it can hold its shield up. */
export type HoldingUnit = ShieldedUnit &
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
    const [first] = slots;
    if (!first) return [];
    const damaged = slots.filter((slot) => slot.destroyed || slot.breached);
    return [
      {
        arm,
        size: entryAt(SIZE_BY_SLOT_NAME, slotKey(first.componentName)),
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
      actuatorPenalty(unit, shield.arm) -
      (unit.shieldDamage?.[shield.arm] ?? 0),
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

const HOLD_NAMES: Readonly<Record<ShieldMode, string>> = {
  none: 'Out of the Way',
  active: 'Raised',
  passive: 'At Side',
};

/**
 * One line for each shield, for a unit's details: how it is held and what it
 * can still take, of what a whole one takes.
 */
export function shieldStatusLines(unit: HoldingUnit): readonly string[] {
  return armShields(unit).map((shield) => {
    const size = `${shield.size.charAt(0).toUpperCase()}${shield.size.slice(1)}`;
    const arm = shield.arm === 'left_arm' ? 'Left Arm' : 'Right Arm';
    return (
      `${size} Shield (${arm}): ${HOLD_NAMES[shieldModeOf(unit, shield.arm)]}, ` +
      `Capacity ${shieldCapacity(unit, shield)} of ${SHIELD_VALUES[shield.size].capacity}`
    );
  });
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

/**
 * What each working shield adds to a punch of its arm under the Core house rule
 * (CoreRulesPhysical.getShieldDamageBoost). `undefined` when none adds anything.
 */
export function shieldPunchBonus(
  unit: ShieldedUnit,
): Readonly<Partial<Record<ShieldArm, number>>> | undefined {
  const working = armShields(unit).filter(
    (shield) =>
      shieldAbsorption(unit, shield) > 0 && shieldCapacity(unit, shield) > 0,
  );
  return working.length === 0
    ? undefined
    : Object.fromEntries(
        working.map(({ arm, size }) => [arm, PUNCH_BONUS[size]]),
      );
}

const PUNCH_BONUS: Readonly<Record<ShieldSize, number>> = {
  small: 1,
  medium: 2,
  large: 3,
};

/**
 * Where a charger's own damage lands. Under the Core house rule the arm of its
 * raised shield takes it all, the left one first
 * (CoreRulesPhysical.shieldChargeDamage).
 */
export function chargerHitLocation<Location extends string>(
  unit: HoldingUnit,
  rolled: Location,
  { optionalRules }: { readonly optionalRules?: readonly string[] },
): Location | ShieldArm {
  return usesCoreShieldBlows(optionalRules)
    ? (raisedShieldArms(unit)[0] ?? rolled)
    : rolled;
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
 * What the shields leave of a hit on a location. A raised shield stands in
 * front of everything it covers, one at the side in front of its arm and the
 * front of that side torso, and one held out of the way in front of its arm
 * alone (Mek.java:6079-6151).
 */
export function absorbWithShields(
  unit: HoldingUnit,
  location: string,
  damage: number,
): {
  readonly damage: number;
  readonly absorbed: readonly IShieldAbsorption[];
} {
  const rear = location.endsWith('_rear');
  const base = rear ? location.slice(0, -'_rear'.length) : location;
  const side = rear || base.endsWith('_leg') ? undefined : SIDE_ARM[base];
  const atSide = armsHolding(unit, 'passive');
  const outOfTheWay = armsHolding(unit, 'none');
  const inTheWay = [
    ...raisedShieldsCovering(unit, base, rear),
    ...(side && atSide.has(side) ? [side] : []),
    ...(outOfTheWay.has(base as ShieldArm) ? [base as ShieldArm] : []),
  ];
  let left = damage;
  const absorbed: IShieldAbsorption[] = [];
  for (const shield of armShields(unit)
    .filter(({ arm }) => inTheWay.includes(arm))
    .sort((a, b) => inTheWay.indexOf(a.arm) - inTheWay.indexOf(b.arm))) {
    if (left <= 0) break;
    const stopped = Math.min(left, shieldAbsorption(unit, shield));
    left -= stopped;
    absorbed.push({ arm: shield.arm, absorbed: stopped });
  }
  return { damage: left, absorbed };
}

/**
 * What a shield stops of one hit: 1 less for each damaged shield slot, 2 for
 * the shoulder and 1 for each other actuator (MiscMounted.java:148-194).
 */
function shieldAbsorption(unit: ShieldedUnit, shield: IArmShield): number {
  return Math.max(
    0,
    SHIELD_VALUES[shield.size].absorption -
      shield.damagedSlots -
      actuatorPenalty(unit, shield.arm),
  );
}

/**
 * The unit after its shields took these hits: each costs the shield 1 point of
 * capacity, whatever it stopped (Mek.java:6153-6180).
 */
export function withShieldHits<T extends Pick<IUnitGameState, 'shieldDamage'>>(
  unit: T,
  absorbed: readonly IShieldAbsorption[] | undefined,
): T {
  if (!absorbed?.length) return unit;
  const shieldDamage = { ...unit.shieldDamage };
  for (const { arm } of absorbed)
    shieldDamage[arm] = (shieldDamage[arm] ?? 0) + 1;
  return { ...unit, shieldDamage };
}

/** What damage needs of a unit that carries shields; nothing without one. */
export function shieldFacts(unit: HoldingUnit): {
  readonly shields?: HoldingUnit;
} {
  return armShields(unit).length > 0
    ? {
        shields: {
          criticalSlotManifest: unit.criticalSlotManifest,
          componentDamage: unit.componentDamage,
          destroyedLocations: unit.destroyedLocations,
          shieldDamage: unit.shieldDamage,
          shieldModes: unit.shieldModes,
          shutdown: unit.shutdown,
          pilotConscious: unit.pilotConscious,
        },
      }
    : {};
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
