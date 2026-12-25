import type { FiringArc, IINarcPodState } from '@/types/gameplay';
import type { CombatLocation } from '@/types/gameplay';
import type {
  IHitLocationEdgeSpend,
  ImprovisedClubType,
  PHYSICAL_ATTACK_LIMBS,
} from '@/types/gameplay/GameSessionAttackEvents';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

export const CORE_PHYSICAL_ATTACK_TYPES = [
  'punch',
  'kick',
  'charge',
  'dfa',
  'push',
  'trip',
  'thrash',
  'jump-jet-attack',
  'brush-off',
  'grapple',
  'break-grapple',
  // A squad's attack on the 'Mech in its hex.
  'leg-attack',
  // A platoon's gas effusers, on a platoon in its hex.
  'toxin-gas',
  'pheromone-gas',
  // A squad attaching to the 'Mech in its hex, and letting go of it.
  'swarm',
  'stop-swarm',
  // A ProtoMech's only melee attack, on a unit in its hex.
  'frenzy',
  // Picking a tree, girder or limb up out of the 'Mech's own hex, and
  // swinging it.
  'find-club',
  'club',
] as const;

export const SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES = [
  'hatchet',
  'sword',
  'mace',
  'lance',
  'retractable-blade',
  'flail',
  'wrecking-ball',
  'backhoe',
  'chainsaw',
  'dual-saw',
  'combine',
  'mining-drill',
  'pile-driver',
  'rock-cutter',
  'spot-welder',
  'chain-whip',
  // A switched on vibroblade; an inactive one swings as a sword.
  'vibroblade',
] as const;

export const SUPPORTED_PHYSICAL_ATTACK_TYPES = [
  ...CORE_PHYSICAL_ATTACK_TYPES,
  ...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
] as const;

export type PhysicalAttackType =
  (typeof SUPPORTED_PHYSICAL_ATTACK_TYPES)[number];

/** The one name of each hand weapon that screens and logs show. */
const PHYSICAL_WEAPON_LABELS: Readonly<
  Record<(typeof SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES)[number], string>
> = {
  hatchet: 'Hatchet',
  sword: 'Sword',
  mace: 'Mace',
  lance: 'Lance',
  'retractable-blade': 'Retractable Blade',
  flail: 'Flail',
  'wrecking-ball': 'Wrecking Ball',
  backhoe: 'Backhoe',
  chainsaw: 'Chainsaw',
  'dual-saw': 'Dual Saw',
  combine: 'Combine',
  'mining-drill': 'Mining Drill',
  'pile-driver': 'Pile Driver',
  'rock-cutter': 'Rock Cutter',
  'spot-welder': 'Spot Welder',
  'chain-whip': 'Chain Whip',
  vibroblade: 'Vibroblade',
};

/** What each improvised club is called in logs. */
export const IMPROVISED_CLUB_NAMES: Readonly<
  Record<ImprovisedClubType, string>
> = { tree: 'tree trunk', girder: 'girder', limb: 'lost limb' };

/** A hand weapon's name, or the attack type itself for most other attacks. */
export function physicalAttackTypeLabel(attackType: string): string {
  if (attackType === 'leg-attack') return 'Leg Attack';
  if (attackType === 'toxin-gas') return 'Toxin Gas';
  if (attackType === 'pheromone-gas') return 'Pheromone Gas';
  if (attackType === 'swarm') return 'Swarm Attack';
  if (attackType === 'stop-swarm') return 'Stop Swarming';
  if (attackType === 'frenzy') return 'Frenzy';
  if (attackType === 'find-club') return 'Pick Up Club';
  if (attackType === 'club') return 'Club';
  return (
    (PHYSICAL_WEAPON_LABELS as Readonly<Partial<Record<string, string>>>)[
      attackType
    ] ?? attackType
  );
}

const ZWEIHANDER_PHYSICAL_ATTACK_TYPE_SET = new Set<string>([
  'punch',
  'club',
  ...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
]);

export function isZweihanderPhysicalAttackType(
  value: PhysicalAttackType | null | undefined,
): value is
  | 'punch'
  | 'club'
  | (typeof SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES)[number] {
  return (
    value !== null &&
    value !== undefined &&
    ZWEIHANDER_PHYSICAL_ATTACK_TYPE_SET.has(value)
  );
}

export type PhysicalHitTable = 'punch' | 'kick' | 'normal';

export type PhysicalTargetObjectType =
  | 'entity'
  | 'building'
  | 'fuelTank'
  | 'gunEmplacement'
  | 'buildingIgnite'
  | 'hexClear'
  | 'hexIgnite';

export function isSupportedPhysicalAttackType(
  value: unknown,
): value is PhysicalAttackType {
  return (
    typeof value === 'string' &&
    (SUPPORTED_PHYSICAL_ATTACK_TYPES as readonly string[]).includes(value)
  );
}

export function physicalTargetObjectTypeForUnitType(
  unitType: string | undefined,
): PhysicalTargetObjectType | undefined {
  const canonical = unitType?.toLowerCase().replace(/[^a-z0-9]/g, '');
  return canonical === 'gunemplacement' ? 'gunEmplacement' : undefined;
}

/**
 * Per `implement-physical-attack-phase` task 2.1: canonical declaration
 * shape emitted by players (human UI + bot). `limb` is required for
 * `punch` and `kick` (which arm / leg) and may be supplied for club
 * attacks. Other attack types ignore `limb`.
 */
export interface IPhysicalAttackDeclaration {
  readonly attackerId: string;
  readonly targetId: string;
  readonly attackType: PhysicalAttackType;
  readonly limb?: PhysicalAttackLimb;
  readonly selectedINarcPod?: PhysicalAttackINarcPodSelection;
}

/**
 * Per `implement-physical-attack-phase` task 2.3: `limb` is required
 * for `punch` and `kick`. We model it as arm-only / leg-only /
 * either to keep the restriction validator narrow.
 */
export type PhysicalAttackLimb = (typeof PHYSICAL_ATTACK_LIMBS)[number];

export type { PhysicalOrderLimb } from '@/types/gameplay/GameSessionAttackEvents';

export type PhysicalAttackINarcPodSelection = Pick<
  IINarcPodState,
  'teamId' | 'podType'
> &
  Partial<Pick<IINarcPodState, 'location'>>;

/**
 * Per `implement-physical-attack-phase` task 3.8: enumerated rejection
 * reasons returned by the restriction validator. Upstream consumers
 * (UI, replay) can switch on these without parsing free-form strings.
 */
export type PhysicalAttackInvalidReason =
  | 'WeaponFiredThisTurn'
  | 'AttackerFiredThisTurn'
  | 'MissingActuator'
  | 'HipDestroyed'
  | 'ShoulderDestroyed'
  | 'SameLimbUsedThisTurn'
  | 'InvalidArmSelection'
  | 'AttackerEvading'
  | 'AttackerSprinted'
  | 'ShieldRaised'
  | 'AttackerCargoInteraction'
  | 'AttackerStuck'
  | 'NoJumpThisTurn'
  | 'MechanicalJumpBooster'
  | 'ChargeJumpMovement'
  | 'NoRunThisTurn'
  | 'ChargeBackwardMovement'
  | 'AttackerInfantry'
  | 'AttackerNotMek'
  | 'AttackerNotProne'
  | 'AttackerQuad'
  | 'AttackerAirborne'
  | 'ArmsFlipped'
  | 'TargetNotMek'
  | 'TargetNotInfantry'
  | 'TargetInfantryOrProtoMek'
  | 'LimbMissing'
  | 'NoArmsQuirk'
  | 'LowArmsQuirk'
  | 'AttackerCarriesClub'
  | 'NoClubInHex'
  | 'AttackerProne'
  | 'AttackerHullDown'
  | 'AttackerCannotUsePhysical'
  | 'AttackerCannotCharge'
  | 'TargetProne'
  | 'TargetMovementIncomplete'
  | 'TargetDropShip'
  | 'ElevationMismatch'
  | 'TargetMissing'
  | 'TargetDestroyed'
  | 'TargetRetreated'
  | 'TargetEjected'
  | 'DifferentBoard'
  | 'TargetPassenger'
  | 'TargetSwarming'
  | 'TargetMakingDFA'
  | 'TargetMakingDisplacementAttack'
  | 'TargetOfDisplacementAttack'
  | 'TargetPushingAnotherMek'
  | 'AttackerTargetOfDisplacementAttack'
  | 'TargetAirborne'
  | 'TargetInsideBuilding'
  | 'InvalidPhysicalTarget'
  | 'TargetBuilding'
  | 'SelfTarget'
  | 'FriendlyTarget'
  | 'TargetNotAdjacent'
  | 'TargetNotInPhysicalRange'
  | 'TargetElevationNotInRange'
  | 'TargetNotSameHex'
  | 'TargetNotDirectlyAhead'
  | 'TargetNotDirectlyBehindFeet'
  | 'TargetNotInFrontArc'
  | 'InvalidBrushOffTarget'
  | 'TerrainNotClearOrPavement'
  | 'TacOpsTripDisabled'
  | 'TacOpsJumpJetAttackDisabled'
  | 'TacOpsGrapplingDisabled'
  | 'CommonImpossible'
  | 'ChainWhipGrappled'
  | 'InvalidLegSelection'
  | 'BothLegsRequiresProne'
  | 'JumpJetsMissingOrDestroyed'
  | 'AttackerJumpedThisTurn'
  | 'LegWeaponFiredThisTurn'
  | 'LandAirMekNotMekMode'
  | 'AttackerAlreadyGrappled'
  | 'AlreadyGrappled'
  | 'AttackerNotBipedMekOrProtoMek'
  | 'AttackerNotMekOrProtoMek'
  | 'TargetNotMekOrProtoMek'
  | 'NotGrappledToTarget'
  | 'TripLimbUnavailable'
  | 'ThrashLimbUnavailable'
  | 'UnsupportedAttackType'
  | 'PhysicalAttackLimitReached'
  | 'RetractableBladeNotExtended'
  | 'WeaponNotCarried'
  | 'WeaponDamaged'
  | 'TargetNotInArc'
  | 'RequiredSpaMissing'
  | 'DestinationBlocked'
  | 'AttackerNotSquad'
  | 'AttackerNotProto'
  | 'AttackerConverted'
  | 'SquadFiredThisTurn'
  | 'SquadFlying'
  | 'SquadBurdened'
  | 'SquadCannotClimb'
  | 'SquadJumpedOnBooster'
  | 'SquadSwarming'
  | 'LayingCharges'
  | 'SquadNotSwarming'
  | 'TargetNotInWater'
  | 'AttackerHasNoEffuser'
  | 'TargetNotPlatoon'
  | 'TargetProtectedFromGas'
  | 'TargetAlreadyImpaired';

export interface IPhysicalAttackElevationContext {
  readonly attackerBaseElevation: number;
  readonly attackerArmElevation: number;
  readonly targetBaseElevation: number;
  readonly targetTopElevation: number;
  readonly targetIsAirborneVTOLOrWiGE?: boolean;
}

export interface IPhysicalAttackTerrainContext {
  readonly attackerWaterDepth?: number;
  readonly targetWaterDepth?: number;
  readonly attackerInBuilding: boolean;
  readonly targetInBuilding: boolean;
  /** The attacker's hex, for whether it stands on a roof or bridge. */
  readonly attackerTerrainFeatures?: readonly ITerrainFeature[];
  readonly targetTerrainFeatures?: readonly ITerrainFeature[];
  /** Ground levels of the two hexes. */
  readonly attackerHexElevation?: number;
  readonly targetHexElevation?: number;
  readonly attackerBuildingId?: string;
  readonly targetBuildingId?: string;
  /** What the target's hex adds: woods, smoke, or a shared building. */
  readonly targetTerrainModifier?: number;
  /** The target is bogged down. */
  readonly targetStuck?: boolean;
}

export interface IPhysicalToHitResult {
  readonly baseToHit: number;
  readonly finalToHit: number;
  readonly modifiers: readonly IPhysicalModifier[];
  readonly allowed: boolean;
  readonly restrictionReason?: string;
  /**
   * Per `implement-physical-attack-phase` task 3.8: typed rejection
   * reason matching the `IPhysicalAttackRestriction.reasonCode`.
   */
  readonly restrictionReasonCode?: PhysicalAttackInvalidReason;
  readonly automaticHit?: boolean;
  readonly automaticHitReason?: string;
}

export interface IPhysicalModifier {
  readonly name: string;
  readonly value: number;
  readonly source: string;
}

export interface IPhysicalDamageResult {
  readonly targetDamage: number;
  readonly attackerDamage: number;
  readonly targetPSR: boolean;
  readonly attackerPSR: boolean;
  readonly attackerPSRModifier: number;
  readonly hitTable: PhysicalHitTable;
  readonly targetDisplaced: boolean;
  /** What reaches a location with working spikes; only previews carry it. */
  readonly damageOnSpikes?: number;
  /** Set when `damageOnSpikes` is what is left of each cluster of this size. */
  readonly spikesPerCluster?: number;
}

export interface IPhysicalAttackResult {
  readonly hitTable?: PhysicalHitTable;
  readonly hitArc?: FiringArc;
  readonly attackType: PhysicalAttackType;
  readonly toHitNumber: number;
  readonly roll: number;
  readonly hit: boolean;
  readonly targetDamage: number;
  readonly attackerDamage: number;
  readonly targetPSR: boolean;
  readonly attackerPSR: boolean;
  readonly attackerPSRModifier: number;
  /** A missed two-handed mace swing owes this second roll, at no modifier. */
  readonly attackerGripPSR?: true;
  readonly hitLocation?: CombatLocation;
  /** The Edge reroll that chose `hitLocation`. */
  readonly hitLocationEdge?: IHitLocationEdgeSpend;
  readonly restrictionReasonCode?: PhysicalAttackInvalidReason;
  readonly targetDisplaced: boolean;
  readonly automaticHit?: boolean;
  readonly automaticHitReason?: string;
}

export interface IPhysicalAttackRestriction {
  allowed: boolean;
  reason?: string;
  /**
   * Per `implement-physical-attack-phase` task 3.8: typed rejection
   * reason. Optional for backward-compat — existing callers read the
   * free-form `reason`; new code should branch on `reasonCode`.
   */
  reasonCode?: PhysicalAttackInvalidReason;
}

export type { IPhysicalAttackInput } from './typesInput';
export type {
  IChooseBestPhysicalAttackOptions,
  IPhysicalAttackCandidate,
  IPhysicalAttackOption,
  IPhysicalAttackSelfRisk,
  IPhysicalAttackUnitStatePair,
} from './typesOptions';
