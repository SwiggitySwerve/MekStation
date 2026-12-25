import type {
  IPhysicalDominoStepOutDecisionPayload,
  IUnitGameState,
} from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  PhysicalAttackINarcPodSelection,
  PhysicalOrderLimb,
} from './physicalAttacks';

/**
 * Attacker / target bag passed by callers that supply per-unit static
 * data not stored on `IGameUnit` (tonnage, etc.).
 */
export interface IPhysicalAttackContext extends Pick<
  IPhysicalAttackInput,
  | 'attackerTonnage'
  | 'targetTonnage'
  | 'pilotingSkill'
  | 'hasTSM'
  | 'hasIndustrialTSM'
  | 'isUnderwater'
  | 'attackerWaterDepth'
  | 'arm'
  | 'twoHandedZweihander'
  | 'hexesMoved'
  | 'weaponsFiredFromArm'
  | 'targetObjectType'
  | 'targetMovementComplete'
  | 'limbsUsedThisTurn'
  | 'limb'
  | 'lowerArmActuatorPresent'
  | 'handActuatorPresent'
  | 'upperLegActuatorPresent'
  | 'footActuatorPresent'
  | 'leftLegHasTalons'
  | 'rightLegHasTalons'
  | 'leftArmHasTalons'
  | 'rightArmHasTalons'
  | 'leftFootActuatorPresent'
  | 'rightFootActuatorPresent'
  | 'leftArmFootActuatorPresent'
  | 'rightArmFootActuatorPresent'
  | 'leftArmHasClaw'
  | 'rightArmHasClaw'
  | 'leftArmCarryingCargo'
  | 'rightArmCarryingCargo'
  | 'attackerJumpedThisTurn'
  | 'attackerUsedMechanicalJumpBooster'
  | 'attackerJumpMP'
  | 'attackerRanThisTurn'
  | 'attackerUnitType'
  | 'attackerMovementMode'
  | 'attackerConversionMode'
  | 'attackerIsAirborneVTOLOrWiGE'
  | 'targetUnitType'
  | 'targetProne'
  | 'targetIsAirborne'
  | 'attackerMovedBackwardThisTurn'
  | 'retractableBladeExtended'
  | 'pushDestinationValid'
  | 'pilotAbilities'
  | 'unitQuirks'
  | 'designatedEnvironment'
  | 'environmentalLight'
  | 'targetIlluminated'
  | 'elevationDifference'
  | 'elevationContext'
  | 'terrainContext'
  | 'optionalRules'
  | 'tacOpsTripAttackEnabled'
  | 'tacOpsGrapplingEnabled'
  | 'grappleSide'
  | 'attackerGrappledTargetId'
  | 'targetGrappledTargetId'
  | 'attackerIsGrappleAttacker'
  | 'targetIsGrappleAttacker'
  | 'attackerChainWhipGrappled'
  | 'leftArmAesFunctional'
  | 'rightArmAesFunctional'
  | 'attackerWeightClass'
  | 'targetWeightClass'
  | 'attackerAlreadyGrappled'
  | 'targetInFrontArc'
  | 'leftTripLimbUsable'
  | 'rightTripLimbUsable'
  | 'legAesFunctional'
  | 'thrashBlockingTerrains'
  | 'hasWorkingThrashArmOrLeg'
  | 'tacOpsJumpJetAttackEnabled'
  | 'jumpJetAttackSelectedLeg'
  | 'leftReadyJumpJetCount'
  | 'rightReadyJumpJetCount'
  | 'leftLegWet'
  | 'rightLegWet'
  | 'leftLegWeaponFiredThisTurn'
  | 'rightLegWeaponFiredThisTurn'
  | 'standingAttackerHeightAboveTargetHeight'
  | 'proneTargetElevationInRange'
  | 'targetDirectlyAheadOfFeet'
  | 'targetDirectlyBehindFeet'
  | 'targetIsSwarmingInfantryOnAttacker'
  | 'targetIsINarcPod'
  | 'armAesFunctional'
  | 'torsoMountedCockpit'
  | 'headSensorHits'
  | 'centerTorsoSensorHits'
  | 'defenderHasMagneticClaws'
> {
  /**
   * Optional runtime weapon-id -> location map supplied by callers when
   * `IUnitGameState.weaponLocationById` was not seeded onto `GameCreated`.
   */
  readonly weaponLocationById?: Readonly<Record<string, string>>;
  readonly selectedINarcPod?: PhysicalAttackINarcPodSelection;
  readonly blockerStepOutDecision?: IPhysicalDominoStepOutDecisionPayload;
}

/** The bag of an order, which may name both arms (`bothArms.ts`). */
export type IPhysicalAttackOrderContext = Omit<
  IPhysicalAttackContext,
  'limb'
> & { readonly limb?: PhysicalOrderLimb };

type LimbSide = 'left' | 'right';

const ARM_LOCATIONS: Record<LimbSide, readonly string[]> = {
  left: ['left_arm', 'la'],
  right: ['right_arm', 'ra'],
};

const LEG_LOCATIONS: Record<LimbSide, readonly string[]> = {
  left: ['left_leg', 'll'],
  right: ['right_leg', 'rl'],
};

function normalizeMountedLocation(location: string | undefined): string {
  return (location ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/**
 * The weapons fired this turn from the given limb, or from either of the pair.
 * A weapon with no known location counts as fired from it.
 */
function firedWeaponIdsFrom(
  unit: Pick<IUnitGameState, 'weaponsFiredThisTurn' | 'weaponLocationById'>,
  locations: Record<LimbSide, readonly string[]>,
  side?: LimbSide,
): readonly string[] {
  const firedWeaponIds = unit.weaponsFiredThisTurn ?? [];
  if (firedWeaponIds.length === 0) return [];

  const weaponLocationById = unit.weaponLocationById;
  if (weaponLocationById === undefined) return firedWeaponIds;

  const accepted = side
    ? locations[side]
    : [...locations.left, ...locations.right];
  return firedWeaponIds.filter((weaponId) => {
    const mountedLocation = normalizeMountedLocation(
      weaponLocationById[weaponId],
    );
    return mountedLocation.length === 0 || accepted.includes(mountedLocation);
  });
}

export function firedWeaponIdsFromMountedArm(
  unit: Pick<IUnitGameState, 'weaponsFiredThisTurn' | 'weaponLocationById'>,
  arm?: LimbSide,
): readonly string[] {
  return firedWeaponIdsFrom(unit, ARM_LOCATIONS, arm);
}

export function firedWeaponIdsFromMountedLeg(
  unit: Pick<IUnitGameState, 'weaponsFiredThisTurn' | 'weaponLocationById'>,
  leg?: LimbSide,
): readonly string[] {
  return firedWeaponIdsFrom(unit, LEG_LOCATIONS, leg);
}

/**
 * Per `implement-physical-attack-phase` task 3.8: project a
 * restriction result's reason code to the canonical trigger source
 * consumed by the PSR queue. Used only for `AttackerProne` and
 * `LimbMissing` today; unknown codes fall through to a generic
 * descriptor.
 */
export function buildRestrictionEventReason(
  restriction: IPhysicalAttackRestriction,
): string {
  return (
    restriction.reasonCode ?? restriction.reason ?? 'PhysicalAttackInvalid'
  );
}
