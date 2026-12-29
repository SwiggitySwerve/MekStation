import { hasPhysicalAptitude } from '@/utils/gameplay/naturalAptitude';
import {
  physicalAttackTypeLabel,
  type IPhysicalAttackSelfRisk,
  type IPhysicalDamageResult,
  type PhysicalAttackInvalidReason,
  type PhysicalOrderLimb,
  type PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import type { PhysicalAttackIntentVariant } from './overlays/PhysicalAttackIntentArrow';

export { DEFAULT_COMPONENT_DAMAGE as EMPTY_DAMAGE } from '@/utils/gameplay/componentDamage';

export function missWarning(
  onMiss?: IPhysicalAttackSelfRisk['onMiss'],
): string {
  return onMiss === 'AttackerFalls' ? 'Fall on miss' : '';
}

/**
 * Human-readable copy for every validator rejection reason, consumed by
 * PhysicalAttackPanel, the tactical dock physical-attack commands, and the
 * command preview. The non-Partial Record annotation is a compile-time
 * exhaustiveness check (audit finding A-11): adding a code to
 * PhysicalAttackInvalidReason without copy here breaks the build instead of
 * silently rendering a blank reason in the UI. Entries follow the union's
 * declaration order in physicalAttacks/types.ts.
 */
export const REASON_COPY: Record<PhysicalAttackInvalidReason, string> = {
  WeaponFiredThisTurn: 'Arm fired a weapon this round',
  AttackerFiredThisTurn: 'Fired weapons or spotted this round',
  MissingActuator: 'Required actuator is missing',
  HipDestroyed: 'Hip actuator destroyed',
  ShoulderDestroyed: 'Shoulder actuator destroyed',
  SameLimbUsedThisTurn: 'Limb already used for a physical attack',
  InvalidArmSelection: 'Select a valid arm',
  AttackerEvading: 'Attacker is evading',
  AttackerSprinted: 'Attacker sprinted',
  ShieldRaised: 'Shield on the punching arm is raised',
  AttackerCargoInteraction: 'Attacker is loading or unloading cargo',
  AttackerStuck: 'Attacker is stuck',
  NoJumpThisTurn: 'DFA requires jumping this round',
  MechanicalJumpBooster: 'DFA cannot use mechanical jump boosters',
  ChargeJumpMovement: 'Charge cannot include jump movement',
  NoRunThisTurn: 'Charge requires running this round',
  ChargeBackwardMovement: 'Charge cannot include backward movement',
  AttackerInfantry: 'Infantry cannot perform DFA',
  AttackerNotMek: "Attacker must be a 'Mech",
  AttackerNotProne: 'Attacker must be prone',
  AttackerQuad: 'Quad BattleMechs cannot punch or push',
  AttackerAirborne: 'Attacker is airborne',
  ArmsFlipped: 'Rear-flipped arms cannot punch or push',
  TargetNotMek: "Target must be a 'Mech",
  TargetNotInfantry: 'Target must be infantry',
  TargetInfantryOrProtoMek: 'Cannot charge Infantry or ProtoMech targets',
  LimbMissing: 'Limb is missing',
  NoArmsQuirk: 'No Arms quirk prevents this attack',
  LowArmsQuirk: 'Low Arms has no source-backed combat restriction',
  AttackerCarriesClub: 'Already carrying a club',
  NoClubInHex: 'Nothing in this hex to use as a club',
  AttackerProne: 'Attacker is prone',
  AttackerHullDown: 'Attacker is hull-down',
  AttackerCannotUsePhysical: 'This unit cannot make physical attacks',
  AttackerCannotCharge: 'This unit cannot charge',
  TargetProne: 'Target is prone',
  TargetMovementIncomplete: 'Charge target has not completed movement',
  TargetDropShip: 'DFA cannot target DropShips',
  ElevationMismatch: 'Target must be at the same elevation',
  TargetMissing: 'Target no longer exists',
  TargetDestroyed: 'Target is destroyed',
  TargetRetreated: 'Target has retreated',
  TargetEjected: 'Target has ejected',
  DifferentBoard: 'Target is on another board',
  TargetSwarming: 'Target is swarming another unit',
  TargetMakingDFA: 'Target is making a DFA attack',
  TargetMakingDisplacementAttack: 'Target is making a displacement attack',
  TargetOfDisplacementAttack: 'Target is already being displaced',
  TargetPushingAnotherMek: 'Target is pushing another unit',
  AttackerTargetOfDisplacementAttack: 'Attacker is already being displaced',
  TargetAirborne: 'Target is airborne',
  TargetInsideBuilding: 'Target is inside another building',
  InvalidPhysicalTarget: 'Target cannot be attacked physically',
  TargetBuilding: 'Cannot push buildings or fuel tanks',
  SelfTarget: 'Cannot target self',
  FriendlyTarget: 'Cannot target friendly unit',
  TargetNotAdjacent: 'Target must be adjacent',
  TargetNotInPhysicalRange: 'Target must be adjacent',
  TargetElevationNotInRange: 'Target elevation is not in range',
  TargetNotSameHex: 'Target must be in the same hex',
  TargetNotDirectlyAhead: 'Push target must be directly ahead',
  TargetNotDirectlyBehindFeet:
    'Prone jump jet attack target must be directly behind',
  TargetNotInFrontArc: 'Target must be in the front arc',
  InvalidBrushOffTarget: 'Brush-off requires swarming infantry or an iNARC pod',
  TerrainNotClearOrPavement: 'Thrash requires clear or pavement terrain',
  TacOpsTripDisabled: 'Trip attacks are disabled for this battle',
  TacOpsJumpJetAttackDisabled: 'TacOps Jump Jet Attack option is disabled',
  TacOpsGrapplingDisabled: 'Grappling is switched off in this battle',
  CommonImpossible: 'Common physical attack state blocks this attack',
  ChainWhipGrappled: 'Blocked by the chain whip grip',
  InvalidLegSelection: 'Jump jet attack must select a leg',
  BothLegsRequiresProne: 'Both-leg jump jet attacks require a prone attacker',
  JumpJetsMissingOrDestroyed: 'Selected leg has no ready jump jets',
  AttackerJumpedThisTurn: 'Attacker already jumped this round',
  LegWeaponFiredThisTurn: 'Selected leg fired a weapon this round',
  LandAirMekNotMekMode: 'LAM must be in Mek mode',
  AttackerAlreadyGrappled: 'Attacker is already grappled',
  AlreadyGrappled: 'Unit is already grappled',
  AttackerNotBipedMekOrProtoMek: "Attacker must be a biped 'Mech or ProtoMek",
  AttackerNotMekOrProtoMek: "Attacker must be a 'Mech or ProtoMek",
  TargetNotMekOrProtoMek: "Target must be a 'Mech or ProtoMek",
  NotGrappledToTarget: 'Target is not the grappled unit',
  TripLimbUnavailable: 'No usable trip limb',
  ThrashLimbUnavailable: 'No working arm or leg available',
  UnsupportedAttackType: 'Attack type is unsupported',
  PhysicalAttackLimitReached: 'Physical attack allowance used this round',
  RetractableBladeNotExtended: 'Retractable blade is not extended',
  WeaponNotCarried: 'No such weapon in that arm',
  WeaponDamaged: 'Weapon is damaged',
  TargetNotInArc: 'Target is outside the arc of the attack',
  RequiredSpaMissing: 'Required pilot ability is missing',
  DestinationBlocked: 'Push destination is blocked',
  AttackerConverted: "Attacker is not in its 'Mech mode",
  AttackerNotProto: 'Only a ProtoMech can go into a frenzy',
  AttackerNotSquad: 'Only infantry can make this attack',
  SquadFiredThisTurn: 'The unit fired weapons this round',
  SquadFlying: 'The unit is above the target',
  SquadBurdened: 'The squad still carries a loaded body launcher',
  SquadCannotClimb: "This unit is not able to attack a 'Mech this way",
  SquadJumpedOnBooster: 'The squad jumped on its mechanical booster',
  SquadSwarming: 'The squad is swarming a unit',
  LaidMines: 'It laid mines this round',
  LayingCharges: 'This unit is laying demolition charges',
  AttackerHasNoEffuser: 'No gas effuser of that kind',
  TargetNotPlatoon: 'Gas affects only infantry platoons',
  TargetProtectedFromGas: 'The target is protected from gas',
  TargetAlreadyImpaired: 'The target is already impaired by pheromones',
  SquadNotSwarming: 'The squad is not swarming this unit',
  TargetNotInWater: 'Swimming squads attack legs only in water',
};

export function attackTypeLabel(
  attackType: PhysicalAttackType,
  limb?: PhysicalOrderLimb,
): string {
  // Hand weapons are named by their one owner.
  const base: Partial<Record<PhysicalAttackType, string>> = {
    punch: 'Punch',
    kick: 'Kick',
    charge: 'Charge',
    dfa: 'Death-from-Above',
    push: 'Push',
    trip: 'Trip',
    thrash: 'Thrash',
    'jump-jet-attack': 'Jump Jet Attack',
    'brush-off': 'Brush Off',
    grapple: 'Grapple',
    'break-grapple': 'Break Grapple',
  };
  const label = base[attackType] ?? physicalAttackTypeLabel(attackType);
  if (!limb) return label;
  const limbLabel: Record<PhysicalOrderLimb, string> = {
    leftArm: 'L Arm',
    rightArm: 'R Arm',
    leftLeg: 'L Leg',
    rightLeg: 'R Leg',
    leftTorso: 'L Torso',
    rightTorso: 'R Torso',
    centerTorso: 'C Torso',
    bothArms: 'Both Arms',
  };
  return `${label} (${limbLabel[limb]})`;
}

export function intentVariantFor(
  attackType: PhysicalAttackType,
): PhysicalAttackIntentVariant | null {
  switch (attackType) {
    case 'charge':
      return 'charge';
    case 'dfa':
      return 'dfa';
    case 'push':
      return 'push';
    default:
      return null;
  }
}

/**
 * Letting go needs no roll (StopSwarmAttackHandler.java), nor does picking up a
 * club, unless it is a girder, which has a number to beat.
 */
export const needsNoRoll = (
  attackType: string,
  toHit?: number | null,
): boolean =>
  attackType === 'stop-swarm' || (attackType === 'find-club' && toHit === 0);

/** What a location with spikes takes; clusters of a charge one by one. */
export const spikeDamageText = ({
  damageOnSpikes,
  spikesPerCluster,
}: IPhysicalDamageResult): string | undefined => {
  if (damageOnSpikes === undefined) return undefined;
  return spikesPerCluster === undefined
    ? String(damageOnSpikes)
    : `${damageOnSpikes} of every ${spikesPerCluster}`;
};

/**
 * A swarm order damages nothing itself: attaching is DAMAGE_NONE
 * (SwarmAttackHandler.java:64) and the squad's hits follow turn by turn.
 */
export const dealsNoDamage = (attackType: string): boolean =>
  attackType === 'swarm' ||
  attackType === 'stop-swarm' ||
  attackType === 'find-club';

/** The row and the full forecast must use the same aptitude-adjusted chance. */
export function physicalHitChance(
  attackType: string,
  roll: number,
  abilities?: readonly string[],
): number {
  return getTwoD6HitProbability(
    roll,
    hasPhysicalAptitude(attackType, abilities),
  );
}
