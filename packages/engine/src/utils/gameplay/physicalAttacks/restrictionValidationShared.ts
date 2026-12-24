import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  PhysicalAttackInvalidReason,
  PhysicalAttackLimb,
  PhysicalAttackType,
  PhysicalTargetObjectType,
} from './types';

import { isPhysicalWeaponAttack } from './carriedWeapons';
import {
  attackerPhysicalStateRestriction,
  blocked,
} from './restrictionAttackerState';

export { blocked };

const INVALID_PHYSICAL_TARGET_OBJECT_TYPES = new Set([
  'buildingIgnite',
  'hexClear',
  'hexIgnite',
]);

const CHARGE_DFA_NON_ENTITY_TARGET_OBJECT_TYPES = new Set([
  'building',
  'fuelTank',
]);

export const PUSH_BLOCKED_TARGET_OBJECT_TYPES = new Set([
  'building',
  'fuelTank',
]);
const THRASH_NON_ENTITY_TARGET_OBJECT_TYPES = new Set([
  'building',
  'fuelTank',
  'buildingIgnite',
  'hexClear',
  'hexIgnite',
]);
export const TACOPS_TRIP_ATTACK_OPTIONS = new Set([
  'tacops_trip_attack',
  'advanced_combat_tac_ops_trip_attack',
  'tacops_trip',
]);
export const TACOPS_JUMP_JET_ATTACK_OPTIONS = new Set([
  'tacops_jump_jet_attack',
  'advanced_combat_tac_ops_jump_jet_attack',
  'jump_jet_attack',
]);
export const TACOPS_GRAPPLING_OPTIONS = new Set([
  'tacops_grappling',
  'advanced_combat_tac_ops_grappling',
  'grappling',
]);
const CHARGE_CAPABLE_UNIT_TYPES = new Set([
  'battlemech',
  'mek',
  'mech',
  'omnimech',
  'industrialmech',
  'vehicle',
  'supportvehicle',
]);
export const NO_HOVER_CHARGE_OPTION_KEYS = new Set([
  'nohovercharge',
  'advancedgroundmovementnohovercharge',
]);

export function physicalTargetObjectInvalidReason(
  attackType: PhysicalAttackType,
  targetObjectType: PhysicalTargetObjectType | undefined,
): PhysicalAttackInvalidReason | undefined {
  if (targetObjectType === undefined) return undefined;
  if (INVALID_PHYSICAL_TARGET_OBJECT_TYPES.has(targetObjectType)) {
    return 'InvalidPhysicalTarget';
  }
  if (
    (attackType === 'charge' || attackType === 'dfa') &&
    CHARGE_DFA_NON_ENTITY_TARGET_OBJECT_TYPES.has(targetObjectType)
  ) {
    return 'InvalidPhysicalTarget';
  }
  if (
    attackType === 'push' &&
    PUSH_BLOCKED_TARGET_OBJECT_TYPES.has(targetObjectType)
  ) {
    return 'TargetBuilding';
  }
  if (
    attackType === 'thrash' &&
    THRASH_NON_ENTITY_TARGET_OBJECT_TYPES.has(targetObjectType)
  ) {
    return 'InvalidPhysicalTarget';
  }
  return undefined;
}

/**
 * Per `implement-physical-attack-phase` task 3.5: same limb (arm or leg)
 * SHALL NOT be used for both a kick and a punch in the same turn.
 * Returns the conflict when `input.limb` is already in the used-list.
 */
export function limbConflict(
  limb: PhysicalAttackLimb | undefined,
  usedThisTurn: readonly PhysicalAttackLimb[] | undefined,
): boolean {
  if (!limb) return false;
  if (!usedThisTurn || usedThisTurn.length === 0) return false;
  return usedThisTurn.includes(limb);
}

function targetExistenceRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (input.targetExists === false) {
    return blocked(
      'Physical attacks require an existing target',
      'TargetMissing',
    );
  }

  if (
    input.targetObjectType &&
    INVALID_PHYSICAL_TARGET_OBJECT_TYPES.has(input.targetObjectType)
  ) {
    return blocked(
      'Physical attacks cannot target woods-clearing, building-ignition, or hex-ignition targets',
      'InvalidPhysicalTarget',
    );
  }

  return undefined;
}

function targetLifecycleRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (input.targetDestroyed) {
    return blocked(
      'Physical attacks cannot target destroyed units',
      'TargetDestroyed',
    );
  }

  if (input.targetRetreated) {
    return blocked(
      'Physical attacks cannot target retreated units',
      'TargetRetreated',
    );
  }

  if (input.targetEjected) {
    return blocked(
      'Physical attacks cannot target ejected units',
      'TargetEjected',
    );
  }

  return undefined;
}

function targetPhysicalStateRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (input.targetIsPassenger) {
    return blocked(
      'Physical attacks cannot target transported passengers',
      'TargetPassenger',
    );
  }

  if (input.targetIsSwarming && input.attackType !== 'brush-off') {
    return blocked(
      'Physical attacks cannot target units conducting a swarm attack',
      'TargetSwarming',
    );
  }

  if (input.targetIsMakingDFA) {
    return blocked(
      'Physical attacks cannot target units making a DFA attack',
      'TargetMakingDFA',
    );
  }

  const dfaTargetIsAirborneVtolOrWige =
    input.attackType === 'dfa' && input.targetIsAirborneVTOLorWIGE;

  if (input.targetIsAirborne && !dfaTargetIsAirborneVtolOrWige) {
    return blocked(
      'Physical attacks cannot target airborne units',
      'TargetAirborne',
    );
  }

  return undefined;
}

function targetRelationshipRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (
    input.targetOccupiedBuildingId &&
    input.targetOccupiedBuildingId !== input.attackerOccupiedBuildingId
  ) {
    return blocked(
      'Physical attacks cannot target units inside another building',
      'TargetInsideBuilding',
    );
  }

  if (input.targetIsSelf) {
    return blocked('Physical attacks cannot target the attacker', 'SelfTarget');
  }

  if (input.targetIsFriendly) {
    return blocked(
      'Physical attacks cannot target friendly units',
      'FriendlyTarget',
    );
  }

  return undefined;
}

function thrashTargetRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (
    input.attackType === 'thrash' &&
    input.targetObjectType &&
    THRASH_NON_ENTITY_TARGET_OBJECT_TYPES.has(input.targetObjectType)
  ) {
    return blocked(
      'Thrash attacks require an infantry unit target',
      'InvalidPhysicalTarget',
    );
  }

  return undefined;
}

/** A kick at infantry or battle armor in the attacker's own hex. */
export function stompsInfantry(input: IPhysicalAttackInput): boolean {
  return (
    input.attackType === 'kick' &&
    input.targetDistance === 0 &&
    infantryUnitType(input.targetUnitType)
  );
}

/** Refused in the own hex by their own rules, never for range. */
const OWN_HEX_ATTACKS: ReadonlySet<string> = new Set([
  'kick',
  'punch',
  'push',
  'trip',
]);

/**
 * Attacks the range rule lets into the attacker's own hex
 * (PhysicalAttackAction.java:97-100, TripAttackAction.java:122-125). Whether one
 * lands there is for elevation, arc and direction to say. Charge, Death From
 * Above, grapple and jump jet attacks need the next hex.
 */
function reachesOwnHex(input: IPhysicalAttackInput): boolean {
  return (
    input.targetDistance === 0 &&
    (OWN_HEX_ATTACKS.has(input.attackType) ||
      isPhysicalWeaponAttack(input.attackType))
  );
}

/** Attacks made only inside the attacker's own hex, as their refusals name them. */
const SAME_HEX_ATTACKS: Readonly<Partial<Record<string, string>>> = {
  thrash: 'Thrash',
  'leg-attack': "Anti-'Mech",
  swarm: "Anti-'Mech",
  frenzy: 'Frenzy',
  'toxin-gas': 'Gas',
  'pheromone-gas': 'Gas',
};

/** The attacks a full grapple bars, besides hand weapons and clubs. */
const GRAPPLE_BARS: ReadonlySet<string> = new Set([
  'kick',
  'punch',
  'push',
  'club',
  'jump-jet-attack',
]);

/**
 * A fully grappled 'Mech, held by both sides, can only break free
 * (PhysicalAttackAction.java:142-145). A chain whip grip holds one side and has
 * its own rule.
 */
function grappleLockRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  const barred =
    input.attackerGrappledTargetId !== undefined &&
    input.attackerChainWhipGrappled !== true &&
    (GRAPPLE_BARS.has(input.attackType) ||
      isPhysicalWeaponAttack(input.attackType));
  return barred
    ? blocked('Locked in a grapple', 'AttackerAlreadyGrappled')
    : undefined;
}

function targetDistanceRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  const sameHex = SAME_HEX_ATTACKS[input.attackType];
  if (input.targetDistance !== undefined && sameHex) {
    const refusal = `${sameHex} attacks require a target in the same hex`;
    if (input.targetDistance !== 0) return blocked(refusal, 'TargetNotSameHex');
  } else if (
    input.targetDistance !== undefined &&
    input.attackType === 'brush-off'
  ) {
    if (input.targetDistance > 1) {
      return blocked(
        'Brush-off attacks require an attached or adjacent target',
        'TargetNotAdjacent',
      );
    }
  } else if (
    input.targetDistance !== undefined &&
    input.targetDistance !== 1 &&
    !reachesOwnHex(input)
  ) {
    return blocked(
      'Physical attacks require an adjacent target',
      'TargetNotAdjacent',
    );
  }

  return { allowed: true };
}

export function sharedPhysicalTargetRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  return (
    targetExistenceRestriction(input) ??
    targetLifecycleRestriction(input) ??
    attackerPhysicalStateRestriction(input) ??
    targetPhysicalStateRestriction(input) ??
    targetRelationshipRestriction(input) ??
    grappleLockRestriction(input) ??
    thrashTargetRestriction(input) ??
    targetDistanceRestriction(input)
  );
}

export function chargeDfaDisplacementStateRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  if (input.targetIsMakingDisplacementAttack) {
    return blocked(
      'Target is already making a charge/DFA attack',
      'TargetMakingDisplacementAttack',
    );
  }

  if (
    input.targetedByDisplacementAttackerId !== undefined &&
    input.targetedByDisplacementAttackerId !== input.attackerId
  ) {
    return blocked(
      'Target is the target of another charge/DFA',
      'TargetOfDisplacementAttack',
    );
  }

  return { allowed: true };
}

export function chargeDfaTargetObjectRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction {
  if (
    input.targetObjectType &&
    CHARGE_DFA_NON_ENTITY_TARGET_OBJECT_TYPES.has(input.targetObjectType)
  ) {
    return blocked(
      'Charge and DFA require entity targets',
      'InvalidPhysicalTarget',
    );
  }

  return { allowed: true };
}

export const MEK_UNIT_TYPES = new Set([
  'battlemech',
  'mek',
  'mech',
  'omnimech',
  'industrialmech',
]);
const PROTOMEK_UNIT_TYPES = new Set(['protomek']);
const INFANTRY_UNIT_TYPES = new Set(['infantry', 'battlearmor']);
const DROPSHIP_UNIT_TYPES = new Set(['dropship']);
export const DEFAULT_STANDING_MEK_HEIGHT = 1;

export function canonicalUnitType(
  value: string | undefined,
): string | undefined {
  return value?.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function explicitNonMekUnitType(value: string | undefined): boolean {
  const canonical = canonicalUnitType(value);
  return canonical !== undefined && !MEK_UNIT_TYPES.has(canonical);
}

export function legacyOrMekUnitType(value: string | undefined): boolean {
  const canonical = canonicalUnitType(value);
  return canonical === undefined || MEK_UNIT_TYPES.has(canonical);
}

export function knownMekUnitType(value: string | undefined): boolean {
  const canonical = canonicalUnitType(value);
  return canonical !== undefined && MEK_UNIT_TYPES.has(canonical);
}

export function chargeCapableUnitType(value: string | undefined): boolean {
  const canonical = canonicalUnitType(value);
  return canonical === undefined || CHARGE_CAPABLE_UNIT_TYPES.has(canonical);
}

export function protoMekUnitType(value: string | undefined): boolean {
  const canonical = canonicalUnitType(value);
  return canonical !== undefined && PROTOMEK_UNIT_TYPES.has(canonical);
}

export function battleMekOrProtoMekTarget(
  input: IPhysicalAttackInput,
): boolean {
  if (
    input.targetObjectType !== undefined &&
    input.targetObjectType !== 'entity'
  ) {
    return false;
  }
  return (
    legacyOrMekUnitType(input.targetUnitType) ||
    protoMekUnitType(input.targetUnitType)
  );
}

export function infantryUnitType(value: string | undefined): boolean {
  const canonical = canonicalUnitType(value);
  return canonical !== undefined && INFANTRY_UNIT_TYPES.has(canonical);
}

export function standardInfantryUnitType(value: string | undefined): boolean {
  return canonicalUnitType(value) === 'infantry';
}

export function dropshipUnitType(value: string | undefined): boolean {
  const canonical = canonicalUnitType(value);
  return canonical !== undefined && DROPSHIP_UNIT_TYPES.has(canonical);
}

export function verticalBandsOverlap(input: IPhysicalAttackInput): boolean {
  if (input.elevationDifference === undefined) return true;

  const attackerBottom = 0;
  const attackerTop = input.attackerHeight ?? DEFAULT_STANDING_MEK_HEIGHT;
  const targetBottom = input.elevationDifference;
  const targetTop =
    input.elevationDifference +
    (input.targetHeight ?? DEFAULT_STANDING_MEK_HEIGHT);

  return attackerBottom <= targetTop && attackerTop >= targetBottom;
}
