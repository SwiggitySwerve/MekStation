/**
 * What a prone 'Mech may fire, and its to-hit modifier (MegaMek 48fcb2f64a1b
 * Compute.java:2309-2505, `getProneMods`).
 */
import type { IUnitGameState } from '@/types/gameplay/GameSessionStateTypes';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { hasDualCockpitGunner } from './crewSeats';
import {
  candidateWeaponId,
  type IWeaponIdentityCandidate,
  weaponCandidateLocations,
} from './criticalWeaponManifestStatus';
import { normalizeWeaponMountLocation } from './hullDownRestrictions';
import { legDamage, lostLocations } from './legDamage';
import { PRONE_FIRE_ONE_ARM } from './proneFireId';

type Arm = 'left_arm' | 'right_arm';

/** The unit facts the rule reads. */
export type ProneShooter = Partial<
  Pick<
    IUnitGameState,
    | 'prone'
    | 'isQuad'
    | 'isTripod'
    | 'combatState'
    | 'destroyedLocations'
    | 'componentDamage'
    | 'coreBreachedLeg'
    | 'weaponLocationById'
    | 'criticalSlotManifest'
    | 'crewType'
    | 'crewSeats'
  >
>;

export interface IProneFireContext {
  readonly optionalRules?: readonly string[];
  /**
   * Every weapon the unit declares this turn, in order. Only those before the
   * weapon asked about count; all of them do when it is not among them.
   */
  readonly declaredWeaponIds?: readonly string[];
  /** Where the declared weapons sit, if the unit state does not say. */
  readonly roster?: readonly IWeaponIdentityCandidate[];
}

const otherArm = (arm: Arm): Arm =>
  arm === 'left_arm' ? 'right_arm' : 'left_arm';

/** A four-legged 'Mech carries its front legs in the arm locations. */
const FRONT_LEGS: Readonly<Record<string, string>> = {
  front_left_leg: 'left_arm',
  front_right_leg: 'right_arm',
};

/** Every location the weapon sits in: a split weapon has two. */
function mountLocations(
  unit: ProneShooter,
  weapon: IWeaponIdentityCandidate,
): readonly string[] {
  return weaponCandidateLocations(
    weapon,
    unit.weaponLocationById,
    unit.criticalSlotManifest,
    normalizeWeaponMountLocation,
  ).map((location) => FRONT_LEGS[location] ?? location);
}

/** The arm a weapon sits in, if any. A split weapon belongs to its arm. */
function armOf(
  unit: ProneShooter,
  weapon: IWeaponIdentityCandidate,
): Arm | undefined {
  const locations = mountLocations(unit, weapon);
  return (['left_arm', 'right_arm'] as const).find((arm) =>
    locations.includes(arm),
  );
}

const isProneMech = (unit: ProneShooter): boolean =>
  unit.prone === true && !unit.combatState;

/** All legs attached and no hip hit. */
function hasSoundLegs(unit: ProneShooter): boolean {
  const damage = legDamage(unit, unit.isQuad === true);
  return (
    damage.lost.length === 0 &&
    !damage.actuators.some(({ actuator }) => actuator === ActuatorType.HIP)
  );
}

/** What being prone adds to each of the unit's shots. */
export function proneFireModifier(unit: ProneShooter): number {
  if (unit.prone !== true) return 0;
  const gunner = hasDualCockpitGunner(unit) ? 1 : 0;
  if (unit.combatState || !hasSoundLegs(unit)) return 2 - gunner;
  if (unit.isQuad) return 0;
  return (unit.isTripod ? 1 : 2) - gunner;
}

/** Whether firing one arm's weapons keeps the other arm's from firing. */
function firesOneArmOnly(unit: ProneShooter): boolean {
  return (
    isProneMech(unit) && !((unit.isQuad || unit.isTripod) && hasSoundLegs(unit))
  );
}

/** Why no weapon of the unit, or none in this place, may fire. */
function placeBlockedReason(
  unit: ProneShooter,
  weapon: IWeaponIdentityCandidate,
  optionalRules: readonly string[] | undefined,
): string | undefined {
  const sound = hasSoundLegs(unit);
  if (unit.isQuad && sound) return undefined;
  const lost = (arm: Arm) => lostLocations(unit).includes(arm);
  const armsLost = [lost('left_arm'), lost('right_arm')].filter(Boolean).length;
  if (unit.isQuad) {
    if (legDamage(unit, true).lost.length >= 3)
      return "A prone 'Mech with three legs lost cannot fire";
    if (armsLost === 2)
      return "A prone 'Mech with both front legs lost cannot fire";
  } else if (!(unit.isTripod && sound) && armsLost > 0) {
    if (armsLost === 2) return "A prone 'Mech without arms cannot fire";
    if (!optionalRules?.includes(PRONE_FIRE_ONE_ARM))
      return "A prone 'Mech needs both arms to fire";
    if (armOf(unit, weapon)) return "The 'Mech props itself up on this arm";
  }
  const inLeg = mountLocations(unit, weapon).some((place) =>
    place.endsWith('leg'),
  );
  if (!inLeg) return undefined;
  return unit.isQuad
    ? "A prone 'Mech with leg damage cannot fire rear leg weapons"
    : "A prone 'Mech cannot fire leg weapons";
}

/** Why this weapon may not fire because the unit is prone, if so. */
export function proneFireBlockedReason(
  unit: ProneShooter | undefined,
  weapon: IWeaponIdentityCandidate,
  { optionalRules, declaredWeaponIds = [], roster }: IProneFireContext = {},
): string | undefined {
  if (!unit || !isProneMech(unit)) return undefined;
  const blocked = placeBlockedReason(unit, weapon, optionalRules);
  if (blocked) return blocked;
  const arm = armOf(unit, weapon);
  if (!arm || !firesOneArmOnly(unit)) return undefined;
  const own = declaredWeaponIds.indexOf(candidateWeaponId(weapon));
  const before = own < 0 ? declaredWeaponIds : declaredWeaponIds.slice(0, own);
  const otherFires = before.some(
    (id) =>
      armOf(
        unit,
        roster?.find((mount) => candidateWeaponId(mount) === id) ?? { id },
      ) === otherArm(arm),
  );
  if (!otherFires) return undefined;
  return unit.isQuad
    ? "A prone 'Mech fires the weapons of one front leg only"
    : "A prone 'Mech fires the weapons of one arm only";
}

/**
 * The weapons the computer may still pick from when the unit is prone, and
 * for each of those the arm it sits in where only one arm may fire.
 */
export function proneWeaponChoice<T extends IWeaponIdentityCandidate>(
  unit: ProneShooter,
  weapons: readonly T[],
  context: IProneFireContext,
): {
  readonly weapons: readonly T[];
  readonly armByWeapon?: ReadonlyMap<string, string>;
} {
  if (!isProneMech(unit)) return { weapons };
  const usable = weapons.filter(
    (weapon) =>
      !proneFireBlockedReason(unit, weapon, { roster: weapons, ...context }),
  );
  if (!firesOneArmOnly(unit)) return { weapons: usable };
  const arms = usable.flatMap((weapon) => {
    const arm = armOf(unit, weapon);
    return arm ? [[candidateWeaponId(weapon), arm] as const] : [];
  });
  return { weapons: usable, armByWeapon: new Map(arms) };
}
