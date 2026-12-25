/**
 * Single pure owner for mount-aware attacker facing and weapon firing-arc
 * resolution (A3).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/compute/ComputeArc.java:75,162-164,182-186`:
 *   per-weapon arc check resolves facing via `TurretFacing.weaponFacing`, then
 *   tests `getWeaponArc(weaponId)` against that facing.
 * - `megamek/src/megamek/common/compute/TurretFacing.java:62-64`:
 *   `attacker.isSecondaryArcWeapon(weaponId) ? attacker.getSecondaryFacing() : attacker.getFacing()`.
 * - `megamek/src/megamek/common/units/Mek.java:2499-2504,2533-2535`:
 *   prone Meks cannot change secondary facing (`canChangeSecondaryFacing()` is
 *   false; `clipSecondaryFacing` returns primary `getFacing()`).
 * - `megamek/src/megamek/common/units/Mek.java:2657-2667,2695-2700`:
 *   leg-mounted weapons always fire into primary facing (`!LOC_RIGHT_LEG && !LOC_LEFT_LEG`);
 *   torso (including rear-mounted) and arm weapons use secondary facing.
 * - `megamek/src/megamek/common/compute/Compute.java:2648-2655`:
 *   secondary-target front-arc check uses `attacker.getSecondaryFacing()`.
 * - Vehicle turrets: a main turret weapon uses the secondary facing
 *   (`Tank.java:1306-1308`) and a front turret weapon its own
 *   (`TurretFacing.java:66-68`).
 * - A ProtoMech turns its torso one hexside with all its weapons, or on four
 *   legs its main gun alone to any side (`ProtoMek.java:524-540,650-654`).
 * - Other non-Mech families (`ConvInfantry.java:2719-2721`, `BattleArmor.java:1967-1969`,
 *   `Aero.java:1273-1277`) keep primary `facing` with their existing
 *   `mountingArc`/`mountingArcs`.
 */

import type {
  Facing,
  IHexCoordinate,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { FiringArc, TokenUnitType } from '@/types/gameplay';
import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import type { TorsoTwistDirection } from './firingArc';
import type { IWeaponMountArcProfile } from './weaponMountArcs';

import { chainWhipPartnerId } from './chainWhipHold';
import {
  candidateWeaponId,
  type IWeaponIdentityCandidate,
} from './criticalWeaponManifestStatus';
import { calculateFiringArc, recordedTorsoTwistFacing } from './firingArc';
import { angleOffFacing, determineArc } from './firingArcs';
import { hexEquals } from './hexMath';
import {
  isLegMountedWeaponLocation,
  normalizeWeaponMountLocation,
} from './hullDownRestrictions';
import { canFireInSameHex } from './infantry/ranged';
import { isQuadVee, quadVeeTurretRange } from './movement/quadVee';
import { protoCriticals } from './protomech/criticalHits';
import { frontTurretFacingOf } from './vehicleFiringArc';
import { weaponMountCoversTargetArc } from './weaponMountArcs';

export interface IAttackerArcContext {
  readonly unitId?: string;
  readonly position: IHexCoordinate;
  readonly facing: Facing;
  /** A 'Mech's torso, or a vehicle's main turret. */
  readonly secondaryFacing?: Facing;
  /** Turned directional torso mounts, in hexsides, by weapon id. */
  readonly mountFacings?: Readonly<Record<string, number>>;
  /** A 'Mech's arms are flipped to the rear (`armFlip.ts`). */
  readonly armsFlipped?: boolean;
  /** A dual-turret vehicle's front turret. */
  readonly frontTurretFacing?: Facing;
  /** A saved battle's label; only read when `secondaryFacing` is absent. */
  readonly torsoTwist?: TorsoTwistDirection;
  /**
   * Explicit composed/preview torso facing override (absolute `Facing`).
   * Takes precedence over stored `secondaryFacing` / `torsoTwist` without ever
   * stacking a twist twice.
   */
  readonly composedTwist?: Facing | null;
  /** The same for the front turret. */
  readonly composedFrontTurret?: Facing | null;
  readonly prone?: boolean;
  /** This 'Mech's torso does not turn at all (`torsoTwistRange` is 0). */
  readonly torsoFixed?: boolean;
  /** A four-legged ProtoMech: only its main gun turns. */
  readonly onlyMainGunTurns?: boolean;
  readonly unitType?: string | null;
  readonly tokenUnitType?: TokenUnitType | null;
  readonly combatStateKind?: string | null;
  /**
   * In a chain whip grip: the other unit in it, its only target, is in every
   * arc (ComputeArc.java:71-73).
   */
  readonly chainWhipGripped?: boolean;
}

export interface IWeaponMountFacingProfile
  extends IWeaponMountArcProfile, IWeaponIdentityCandidate {
  readonly vehicleIsTurretMounted?: boolean;
}

interface IWeaponMountArcEvaluation {
  readonly facing: Facing;
  readonly usesSecondaryFacing: boolean;
  readonly targetArc: FiringArc | null;
  readonly inArc: boolean;
}

const MECH_TORSO_TWIST_UNIT_TYPE_KEYS: ReadonlySet<string> = new Set([
  'battlemech',
  'battlemek',
  'mech',
  'mek',
  'omnimech',
  'omnimek',
  'industrialmech',
  'industrialmek',
  'quadmech',
  'quadmek',
  'tripodmech',
  'tripodmek',
  'landairmech',
  'lam',
]);

/**
 * How many hexsides a 'Mech can turn its torso from its facing. No Torso Twist
 * turns none. A four-legged 'Mech turns none without Extended Torso Twist and
 * one with it (`QuadMek.java:251-265`). Any other 'Mech turns one, or two with
 * the quirk. A QuadVee's torso is a turret (`quadVeeTurretRange`). A ProtoMech without legs turns nothing; on four legs its main gun
 * turns to any side (`ProtoMek.java:524-540`).
 */
export function torsoTwistRange(
  unit: Pick<IUnitGameState, 'isQuad' | 'unitQuirks'> &
    Partial<
      Pick<
        IUnitGameState,
        | 'combatState'
        | 'destroyedLocations'
        | 'conversionMode'
        | 'unitType'
        | 'componentDamage'
        | 'gyroType'
      >
    >,
): 0 | 1 | 2 | 3 {
  if (unit.combatState?.kind === 'proto') {
    const { combatState, destroyedLocations = [] } = unit;
    if (
      protoCriticals({ combatState, destroyedLocations }, ProtoLocation.LEGS) >
      2
    )
      return 0;
    if (!onlyMainGunTurns(unit)) return 1;
    return combatState.state.hasMainGun ? 3 : 0;
  }
  if (isQuadVee(unit)) return quadVeeTurretRange(unit);
  const quirks = unit.unitQuirks ?? [];
  if (quirks.includes('no_twist')) return 0;
  const extended = quirks.includes('ext_twist');
  if (unit.isQuad) return extended ? 1 : 0;
  return extended ? 2 : 1;
}

/** Whether the unit is a four-legged ProtoMech, whose main gun alone turns. */
export function onlyMainGunTurns(
  unit: Partial<Pick<IUnitGameState, 'combatState'>>,
): boolean {
  return (
    unit.combatState?.kind === 'proto' &&
    unit.combatState.state.chassisType === ProtoChassis.QUAD
  );
}

function normalizeArcFacing(facing: Facing): Facing {
  return (((Math.trunc(facing) % 6) + 6) % 6) as Facing;
}

function normalizeUnitTypeKey(
  unitType: string | null | undefined,
): string | undefined {
  if (!unitType) return undefined;
  const normalized = unitType.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalized.length > 0 ? normalized : undefined;
}

/** A previewed twist would bring flipped arms forward (`armFlip.ts`). */
export function armsHeld(
  unit: {
    readonly armsFlipped?: boolean;
    readonly facing: Facing;
    readonly secondaryFacing?: Facing;
  },
  composedTwist?: Facing | null,
): Pick<IAttackerArcContext, 'armsFlipped'> {
  const torso = composedTwist ?? unit.secondaryFacing ?? unit.facing;
  return unit.armsFlipped && torso === unit.facing ? { armsFlipped: true } : {};
}

/**
 * The mount as the unit holds it: a weapon of a flipped arm fires into the rear
 * arc (Mek.java:2664-2665, MegaMek 48fcb2f64), measured from the torso facing.
 */
export function mountAsHeld<T extends IWeaponMountArcProfile>(
  armsFlipped: boolean | undefined,
  location: string | null | undefined,
  mount: T,
): T | IWeaponMountArcProfile {
  const at = normalizeWeaponMountLocation(location);
  return armsFlipped && (at === 'left_arm' || at === 'right_arm')
    ? { mountingArcs: [FiringArc.Rear] }
    : mount;
}

export function attackerArcContextFromUnitState(
  unitId: string,
  unit: IUnitGameState,
  options?: {
    readonly unitType?: string | null;
    readonly composedTwist?: Facing | null;
  },
): IAttackerArcContext {
  return {
    unitId,
    position: unit.position,
    facing: unit.facing,
    secondaryFacing: unit.secondaryFacing,
    ...(unit.mountFacings ? { mountFacings: unit.mountFacings } : {}),
    ...armsHeld(unit, options?.composedTwist),
    frontTurretFacing: frontTurretFacingOf(unit),
    torsoTwist: unit.torsoTwist,
    composedTwist: options?.composedTwist,
    prone: unit.prone === true,
    ...(torsoTwistRange(unit) === 0 ? { torsoFixed: true } : {}),
    ...(onlyMainGunTurns(unit) ? { onlyMainGunTurns: true } : {}),
    unitType: unit.unitType ?? options?.unitType,
    combatStateKind: unit.combatState?.kind,
    ...(chainWhipPartnerId(unit) !== undefined && { chainWhipGripped: true }),
  };
}

export function attackerArcContextFromToken(
  token: IUnitToken,
  options?: {
    readonly composedTwist?: Facing | null;
  },
): IAttackerArcContext {
  return {
    unitId: token.unitId,
    position: token.position,
    facing: token.facing,
    ...(token.unitType === TokenUnitType.Vehicle
      ? {
          secondaryFacing: token.turretFacing,
          frontTurretFacing: token.frontTurretFacing,
        }
      : { secondaryFacing: token.secondaryFacing }),
    ...(token.mountFacings ? { mountFacings: token.mountFacings } : {}),
    ...armsHeld(token, options?.composedTwist),
    composedTwist: options?.composedTwist,
    prone: token.isProne === true,
    tokenUnitType: token.unitType,
    ...(token.unitType === TokenUnitType.ProtoMech && token.onlyMainGunTurns
      ? { onlyMainGunTurns: true }
      : {}),
    ...(token.chainWhipGripped && { chainWhipGripped: true }),
  };
}

/**
 * Whether this attacker can apply BattleMech torso twist (`secondaryFacing`).
 * A ProtoMech's torso turns the same way. Prone Meks, fixed torsos and other
 * represented families stay anchored to primary facing.
 */
export function attackerSupportsTorsoTwist(
  attacker: Pick<
    IAttackerArcContext,
    'prone' | 'torsoFixed' | 'unitType' | 'tokenUnitType' | 'combatStateKind'
  >,
): boolean {
  if (attacker.prone === true || attacker.torsoFixed === true) return false;
  if (attacker.combatStateKind) return attacker.combatStateKind === 'proto';
  if (attacker.tokenUnitType !== undefined && attacker.tokenUnitType !== null) {
    return (
      attacker.tokenUnitType === TokenUnitType.Mech ||
      attacker.tokenUnitType === TokenUnitType.ProtoMech
    );
  }
  const unitTypeKey = normalizeUnitTypeKey(attacker.unitType);
  if (unitTypeKey !== undefined) {
    return MECH_TORSO_TWIST_UNIT_TYPE_KEYS.has(unitTypeKey);
  }
  return true;
}

/**
 * Whether a weapon mount sits in a Mech leg location that never rotates with
 * torso twist (`Mek.java:2695-2700`, plus Tripod center-leg aliases).
 */
export function isUntwistedLegWeaponLocation(
  location: string | null | undefined,
): boolean {
  return isLegMountedWeaponLocation(location);
}

function isVehicleAttacker(
  attacker: Pick<IAttackerArcContext, 'tokenUnitType' | 'combatStateKind'>,
): boolean {
  return (
    attacker.combatStateKind === 'vehicle' ||
    attacker.tokenUnitType === TokenUnitType.Vehicle
  );
}

/** Whether a vehicle carries this weapon in one of its turrets. */
export function isVehicleTurretMount(
  weapon: Pick<
    IWeaponMountFacingProfile,
    'vehicleMountLocation' | 'vehicleIsTurretMounted'
  >,
): boolean {
  return (
    weapon.vehicleIsTurretMounted === true ||
    weapon.vehicleMountLocation === VehicleLocation.TURRET ||
    weapon.vehicleMountLocation === VehicleLocation.TURRET_2
  );
}

/**
 * The arc incoming fire from `from` lies in, as one of the defender's mounts
 * sees it: a turret mount from the turret's facing, any other from the arc on
 * the hull that the shot already carries (ComputeArc.java:182-186).
 */
export function incomingArcOnMount(
  defender: IUnitGameState | undefined,
  mount: Pick<IWeaponMountFacingProfile, 'vehicleMountLocation'> | undefined,
  from: IHexCoordinate | undefined,
  hullArc: FiringArc,
): FiringArc {
  if (!defender || !from || !mount || !isVehicleTurretMount(mount))
    return hullArc;
  return calculateFiringArc(
    from,
    defender.position,
    resolveWeaponMountFacing(
      attackerArcContextFromUnitState(defender.id, defender),
      mount,
    ),
  );
}

/**
 * Effective torso/secondary facing for an attacker, applying at most one
 * absolute facing override and never stacking `torsoTwist` onto
 * `secondaryFacing`.
 */
export function resolveAttackerTorsoFacing(
  attacker: Pick<
    IAttackerArcContext,
    | 'facing'
    | 'secondaryFacing'
    | 'torsoTwist'
    | 'composedTwist'
    | 'prone'
    | 'torsoFixed'
    | 'unitType'
    | 'tokenUnitType'
    | 'combatStateKind'
  >,
): Facing {
  const baseFacing = normalizeArcFacing(attacker.facing);
  // Compute.java:2648-2655 reads a tank's turret as its secondary facing.
  if (!attackerSupportsTorsoTwist(attacker) && !isVehicleAttacker(attacker)) {
    return baseFacing;
  }
  if (attacker.composedTwist !== undefined && attacker.composedTwist !== null) {
    return normalizeArcFacing(attacker.composedTwist);
  }
  if (attacker.secondaryFacing !== undefined) {
    return normalizeArcFacing(attacker.secondaryFacing);
  }
  if (attacker.torsoTwist !== undefined) {
    return recordedTorsoTwistFacing(baseFacing, attacker.torsoTwist);
  }
  return baseFacing;
}

/**
 * Whether a specific weapon mount measures its firing arc against the
 * attacker's secondary (torso) facing rather than primary (leg/chassis) facing.
 */
export function weaponUsesSecondaryFacing(
  attacker: Pick<
    IAttackerArcContext,
    | 'prone'
    | 'unitType'
    | 'tokenUnitType'
    | 'combatStateKind'
    | 'onlyMainGunTurns'
  >,
  weapon: Pick<
    IWeaponMountFacingProfile,
    'location' | 'vehicleMountLocation' | 'vehicleIsTurretMounted'
  >,
): boolean {
  if (isVehicleTurretMount(weapon)) return true;
  if (!attackerSupportsTorsoTwist(attacker)) return false;
  if (
    weapon.vehicleMountLocation !== undefined &&
    weapon.vehicleMountLocation !== null
  ) {
    return false;
  }
  if (attacker.onlyMainGunTurns)
    return normalizeWeaponMountLocation(weapon.location) === 'main_gun';
  return !isUntwistedLegWeaponLocation(weapon.location);
}

/**
 * Effective facing (0-5) a weapon mount measures its firing arc against.
 */
export function resolveWeaponMountFacing(
  attacker: Pick<
    IAttackerArcContext,
    | 'facing'
    | 'secondaryFacing'
    | 'frontTurretFacing'
    | 'torsoTwist'
    | 'composedTwist'
    | 'composedFrontTurret'
    | 'mountFacings'
    | 'prone'
    | 'unitType'
    | 'tokenUnitType'
    | 'combatStateKind'
    | 'onlyMainGunTurns'
  >,
  weapon: Pick<
    IWeaponMountFacingProfile,
    | 'id'
    | 'weaponId'
    | 'location'
    | 'vehicleMountLocation'
    | 'vehicleIsTurretMounted'
  >,
): Facing {
  if (weapon.vehicleMountLocation === VehicleLocation.TURRET_2)
    return normalizeArcFacing(
      attacker.composedFrontTurret ??
        attacker.frontTurretFacing ??
        attacker.facing,
    );
  if (isVehicleTurretMount(weapon))
    return normalizeArcFacing(
      attacker.composedTwist ?? attacker.secondaryFacing ?? attacker.facing,
    );
  const facing = weaponUsesSecondaryFacing(attacker, weapon)
    ? resolveAttackerTorsoFacing(attacker)
    : normalizeArcFacing(attacker.facing);
  // A directional mount turns on top of the torso (TurretFacing.java:76-78).
  const turned = attacker.mountFacings?.[candidateWeaponId(weapon)] ?? 0;
  return normalizeArcFacing((facing + turned) as Facing);
}

/**
 * A wing gun covers its own half of the arc, straight ahead and straight
 * behind included (ComputeArc.java:287-321). A spheroid's side guns, which turn
 * all the way round, share those two lines: ahead is the right side's, behind
 * the left's (:392-402). Vehicles have mounts of their own.
 */
function wingCovers(
  weapon: Pick<
    IWeaponMountFacingProfile,
    'location' | 'vehicleMountLocation' | 'mountingArcs'
  >,
  angle: number,
): boolean {
  if (weapon.vehicleMountLocation != null) return true;
  const [, side] =
    /^(left|right)_(?:wing|side)$/i.exec(weapon.location ?? '') ?? [];
  if (!side) return true;
  const left = side.toLowerCase() === 'left';
  const behind = Math.abs(angle) === 180;
  if (angle === 0 || behind)
    return (weapon.mountingArcs?.length ?? 0) <= 1 || left === behind;
  return left ? angle < 0 : angle > 0;
}

/**
 * Evaluate a single weapon mount's effective facing, target arc, and arc
 * coverage against `targetPosition`. Only eligible infantry mounts can
 * use the front table at the origin.
 */
export function evaluateWeaponMountArc(
  attacker: IAttackerArcContext,
  weapon: IWeaponMountFacingProfile,
  targetPosition: IHexCoordinate,
  distance?: number,
  targetFootprint?: readonly IHexCoordinate[],
): IWeaponMountArcEvaluation {
  const usesSecondaryFacing = weaponUsesSecondaryFacing(attacker, weapon);
  const facing = resolveWeaponMountFacing(attacker, weapon);

  if (
    atZeroRange(attacker, targetPosition, distance) &&
    !canFireInSameHex(attacker, weapon)
  ) {
    return {
      facing,
      usesSecondaryFacing,
      targetArc: null,
      inArc: false,
    };
  }

  const origin = {
    unitId: attacker.unitId ?? '_attacker',
    coord: attacker.position,
    facing,
    prone: attacker.prone === true,
  };
  const mount = mountAsHeld(attacker.armsFlipped, weapon.location, weapon);
  const covers = (hex: IHexCoordinate) =>
    weaponMountCoversTargetArc(mount, determineArc(origin, hex).arc) &&
    wingCovers(weapon, angleOffFacing(origin, hex));
  const targetArc = determineArc(origin, targetPosition).arc;
  // The center labels the arc. Any occupied target hex may qualify the mount
  // from the attacker's center (48fcb2f64, ComputeArc.java:162-163,
  // UnitPosition.java:92-103, FacingArc.java:153-166).
  const inArc =
    attacker.chainWhipGripped === true ||
    covers(targetPosition) ||
    targetFootprint?.some(covers) === true;

  return {
    facing,
    usesSecondaryFacing,
    targetArc,
    inArc,
  };
}

// Compute.java:1538-1548,2003-2017. When a unit occupies several hexes,
// one can overlap a target even though the two centers differ.
function atZeroRange(
  attacker: IAttackerArcContext,
  target: IHexCoordinate,
  distance?: number,
) {
  return distance === undefined
    ? hexEquals(attacker.position, target)
    : distance === 0;
}

export function weaponMountCanFireAtHex(
  attacker: IAttackerArcContext,
  weapon: IWeaponMountFacingProfile,
  targetPosition: IHexCoordinate,
  distance?: number,
  targetFootprint?: readonly IHexCoordinate[],
): boolean {
  return evaluateWeaponMountArc(
    attacker,
    weapon,
    targetPosition,
    distance,
    targetFootprint,
  ).inArc;
}

export function filterWeaponsInMountArc<T extends IWeaponMountFacingProfile>(
  attacker: IAttackerArcContext,
  weapons: readonly T[],
  targetPosition: IHexCoordinate,
  distance?: number,
  targetFootprint?: readonly IHexCoordinate[],
): readonly T[] {
  return weapons.filter((weapon) =>
    weaponMountCanFireAtHex(
      attacker,
      weapon,
      targetPosition,
      distance,
      targetFootprint,
    ),
  );
}

/**
 * Representative facing for volley-level arc labels / OutOfArc details: uses
 * primary leg facing when every weapon in the set is untwisted (e.g. leg-only
 * selection, prone, or non-Mech), and torso facing otherwise.
 */
export function resolveAttackerSummaryFacing(
  attacker: Pick<
    IAttackerArcContext,
    | 'facing'
    | 'secondaryFacing'
    | 'torsoTwist'
    | 'composedTwist'
    | 'prone'
    | 'unitType'
    | 'tokenUnitType'
    | 'combatStateKind'
    | 'onlyMainGunTurns'
  >,
  weapons: readonly Pick<
    IWeaponMountFacingProfile,
    'location' | 'vehicleMountLocation' | 'vehicleIsTurretMounted'
  >[],
): Facing {
  if (
    weapons.length > 0 &&
    weapons.every((weapon) => !weaponUsesSecondaryFacing(attacker, weapon))
  ) {
    return normalizeArcFacing(attacker.facing);
  }
  return resolveAttackerTorsoFacing(attacker);
}

export function resolveAttackerSummaryArc(
  attacker: IAttackerArcContext,
  weapons: readonly IWeaponMountFacingProfile[],
  targetPosition: IHexCoordinate,
  distance?: number,
): FiringArc | null {
  if (atZeroRange(attacker, targetPosition, distance)) {
    // ComputeTerrainMods.java:379-382. Per-mount filtering still applies.
    return weapons.some((weapon) => canFireInSameHex(attacker, weapon))
      ? FiringArc.Front
      : null;
  }
  const facing = resolveAttackerSummaryFacing(attacker, weapons);
  return determineArc(
    {
      unitId: attacker.unitId ?? '_attacker',
      coord: attacker.position,
      facing,
      prone: attacker.prone === true,
    },
    targetPosition,
  ).arc;
}

/**
 * Whether `targetPosition` lies in the attacker's torso/secondary forward arc
 * (used for secondary-target modifier classification per MegaMek
 * `Compute.java:2648-2651`, supporting 1- and 2-hexside twists, prone, and
 * non-Mech preservation).
 */
export function isTargetInAttackerTorsoFrontArc(
  attacker: IAttackerArcContext,
  targetPosition: IHexCoordinate,
): boolean {
  return attackerTorsoArcTo(attacker, targetPosition) === 'front';
}

/** The arc of the attacker's torso facing that a hex lies in. */
export function attackerTorsoArcTo(
  attacker: IAttackerArcContext,
  targetPosition: IHexCoordinate,
): ReturnType<typeof determineArc>['arc'] {
  return determineArc(
    {
      unitId: attacker.unitId ?? '_attacker',
      coord: attacker.position,
      facing: resolveAttackerTorsoFacing(attacker),
      prone: attacker.prone === true,
    },
    targetPosition,
  ).arc;
}
