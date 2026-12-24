/**
 * ProtoMech Critical Hit Rules
 *
 * Owns the ProtoMech critical-slot layout, the number of criticals a
 * determination roll produces, and what each system critical does. Citations
 * are at pinned MegaMek (`goalPins.megamek`
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587):
 *
 * - Slots: Head 2, Arms 2, Legs 3, Torso 3, Main Gun 0
 *   (`ProtoMek.java:334-343` `getNumberOfCriticalSlots`). Every slot in a
 *   location holds the same system (`ProtoMek.java:178-189`), so which slot is
 *   picked never changes the outcome.
 * - Determination roll (TW, no TacOps option): 2-7 none, 8-9 one, 10-11 two,
 *   12 three for a ProtoMech (`TWGameManager.java:23315-23341`). Criticals
 *   stop once the location has no unhit slot (`TWGameManager.java:23472-23479`).
 * - Effects (`TWGameManager.java:21128-21154`): the 2nd Head or Arm critical
 *   destroys that location, the 3rd Leg critical destroys the legs, and the
 *   3rd Torso critical destroys the ProtoMech. A Head critical is a sensor
 *   hit (`Compute.java:2519-2526` reads Head criticals as +1 per hit).
 * - Pilot: a "shaded" critical (`ProtoMek.java:251-258`: 2nd Head/Arm, any
 *   Torso, 3rd Leg/Main Gun) hits the pilot once, capped by the location's
 *   `POSSIBLE_PILOT_DAMAGE` (`ProtoMek.java:129`) less damage that location
 *   already dealt (`TWGameManager.java:21346-21356`).
 */

import type { IUnitGameState } from '@/types/gameplay';

import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

/** `effect` of a near miss that costs a glider 1 MP. */
export const PROTO_WING_HIT_EFFECT = 'proto_wing_hit';

/** Critical slots per location (`ProtoMek.java:334-343`). */
export const PROTO_CRITICAL_SLOTS: Readonly<Record<ProtoLocation, number>> = {
  [ProtoLocation.HEAD]: 2,
  [ProtoLocation.TORSO]: 3,
  [ProtoLocation.LEFT_ARM]: 2,
  [ProtoLocation.RIGHT_ARM]: 2,
  [ProtoLocation.LEGS]: 3,
  [ProtoLocation.MAIN_GUN]: 0,
  [ProtoLocation.FRONT_LEGS]: 0,
  [ProtoLocation.REAR_LEGS]: 0,
};

/**
 * Pilot hits a location can cause in total (`ProtoMek.java:129`,
 * `POSSIBLE_PILOT_DAMAGE`).
 */
export const PROTO_POSSIBLE_PILOT_DAMAGE: Readonly<
  Record<ProtoLocation, number>
> = {
  [ProtoLocation.HEAD]: 1,
  [ProtoLocation.TORSO]: 3,
  [ProtoLocation.LEFT_ARM]: 1,
  [ProtoLocation.RIGHT_ARM]: 1,
  [ProtoLocation.LEGS]: 1,
  [ProtoLocation.MAIN_GUN]: 0,
  [ProtoLocation.FRONT_LEGS]: 0,
  [ProtoLocation.REAR_LEGS]: 0,
};

/** System name per location (`ProtoMek.java:131`, `SYSTEM_NAMES`). */
const PROTO_SYSTEM_NAME: Readonly<Partial<Record<ProtoLocation, string>>> = {
  [ProtoLocation.HEAD]: 'Head',
  [ProtoLocation.TORSO]: 'Torso',
  [ProtoLocation.LEFT_ARM]: 'Arm',
  [ProtoLocation.RIGHT_ARM]: 'Arm',
  [ProtoLocation.LEGS]: 'Leg',
};

export function isProtoLocation(value: string): value is ProtoLocation {
  return (Object.values(ProtoLocation) as readonly string[]).includes(value);
}

/**
 * The criticals a ProtoMech's location has taken (`ProtoMek.getCritsHit`). A
 * destroyed location counts as every slot hit (`Entity.destroyLocation`).
 */
export function protoCriticals(
  unit: Pick<IUnitGameState, 'combatState' | 'destroyedLocations'>,
  location: ProtoLocation,
): number {
  if (unit.combatState?.kind !== 'proto') return 0;
  const { critsHit, destroyedLocations } = unit.combatState.state;
  return destroyedLocations.includes(location) ||
    unit.destroyedLocations.includes(location)
    ? PROTO_CRITICAL_SLOTS[location]
    : (critsHit?.[location] ?? 0);
}

/**
 * Which of the torso's mounts the 1d6 after a torso critical hits, if any: a
 * biped's 1-2, 3-4 and 5-6 its first, second and third, a quad's 1 to 6 its
 * first to sixth. The last pair counts only above 9 tons
 * (`TWGameManager.java:21159-21257`).
 */
export function torsoMountHit(
  roll: number,
  { isQuad, tonnage }: { readonly isQuad: boolean; readonly tonnage: number },
): number | undefined {
  if (roll > 4 && tonnage <= 9) return undefined;
  return isQuad ? roll - 1 : Math.ceil(roll / 2) - 1;
}

/** Number of criticals produced by a 2d6 determination total. */
export function protoCriticalHitCount(rollTotal: number): number {
  if (rollTotal <= 7) return 0;
  if (rollTotal <= 9) return 1;
  if (rollTotal <= 11) return 2;
  return 3;
}

/** `ProtoMek.shaded`: whether the `numHit`-th critical hurts the pilot. */
export function isProtoShadedCritical(
  location: ProtoLocation,
  numHit: number,
): boolean {
  switch (location) {
    case ProtoLocation.HEAD:
    case ProtoLocation.LEFT_ARM:
    case ProtoLocation.RIGHT_ARM:
      return numHit === 2;
    case ProtoLocation.TORSO:
      return numHit > 0;
    case ProtoLocation.MAIN_GUN:
    case ProtoLocation.LEGS:
      return numHit === 3;
    default:
      return false;
  }
}

/** Critical count at which a location is destroyed (`undefined` = never). */
function locationDestroyingCritical(
  location: ProtoLocation,
): number | undefined {
  switch (location) {
    case ProtoLocation.HEAD:
    case ProtoLocation.LEFT_ARM:
    case ProtoLocation.RIGHT_ARM:
      return 2;
    case ProtoLocation.LEGS:
      return 3;
    default:
      return undefined;
  }
}

/** One applied ProtoMech critical. */
interface IProtoCriticalApplied {
  readonly location: ProtoLocation;
  /** Zero-based slot index of the slot this critical hit. */
  readonly slotIndex: number;
  readonly systemName: string;
  /** Total criticals on the location after this one. */
  readonly numHit: number;
  readonly locationDestroyed: boolean;
  readonly unitDestroyed: boolean;
  readonly pilotHit: boolean;
}

interface IProtoCriticalInput {
  readonly location: ProtoLocation;
  readonly hits: number;
  /** Criticals already on the location. */
  readonly critsHit: number;
  /** Pilot hits the location has already caused. */
  readonly pilotDamageTaken: number;
}

/**
 * Apply `hits` criticals to one location, stopping when no unhit slot is
 * left or the ProtoMech is destroyed.
 */
export function applyProtoCriticalHits(
  input: IProtoCriticalInput,
): readonly IProtoCriticalApplied[] {
  const slots = PROTO_CRITICAL_SLOTS[input.location];
  const systemName = PROTO_SYSTEM_NAME[input.location] ?? input.location;
  const destroyAt = locationDestroyingCritical(input.location);
  const applied: IProtoCriticalApplied[] = [];
  let critsHit = input.critsHit;
  let pilotTaken = input.pilotDamageTaken;

  for (let i = 0; i < input.hits && critsHit < slots; i += 1) {
    const slotIndex = critsHit;
    critsHit += 1;
    const pilotHit =
      isProtoShadedCritical(input.location, critsHit) &&
      PROTO_POSSIBLE_PILOT_DAMAGE[input.location] - pilotTaken > 0;
    if (pilotHit) pilotTaken += 1;
    const unitDestroyed =
      input.location === ProtoLocation.TORSO && critsHit === slots;
    applied.push({
      location: input.location,
      slotIndex,
      systemName,
      numHit: critsHit,
      locationDestroyed: destroyAt !== undefined && critsHit === destroyAt,
      unitDestroyed,
      pilotHit,
    });
    if (unitDestroyed) break;
  }
  return applied;
}
