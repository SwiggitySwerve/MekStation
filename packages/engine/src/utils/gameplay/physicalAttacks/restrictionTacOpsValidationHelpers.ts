import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { hasOptionalRule } from '../optionalRuleKeys';
import { type BrushOffAttackInvalidReason } from './brushOffEligibility';
import { type GrappleAttackInvalidReason } from './grappleEligibility';
import {
  type JumpJetAttackInvalidReason,
  type JumpJetAttackSelectedLeg,
} from './jumpJetAttackEligibility';
import { attackerLocationDestroyed } from './restrictionLimbValidationHelpers';
import { explicitNonMekUnitType } from './restrictionValidationShared';
import { type ThrashAttackInvalidReason } from './thrashEligibility';
import { type TripAttackInvalidReason } from './tripEligibility';
import {
  type IPhysicalAttackInput,
  type PhysicalAttackInvalidReason,
} from './types';

/** TacOps trip attack enabled via flag or optional-rule aliases. */
export function tripAttackEnabled(input: IPhysicalAttackInput): boolean {
  return (
    input.tacOpsTripAttackEnabled === true ||
    hasOptionalRule(
      input.optionalRules,
      'tacopstripattack',
      'advancedcombattacopstripattack',
      'tacopstrip',
    )
  );
}

/** TacOps jump-jet attack enabled via flag or optional-rule aliases. */
export function jumpJetAttackEnabled(
  input: Pick<
    IPhysicalAttackInput,
    'optionalRules' | 'tacOpsJumpJetAttackEnabled'
  >,
): boolean {
  return (
    input.tacOpsJumpJetAttackEnabled === true ||
    hasOptionalRule(
      input.optionalRules,
      'tacopsjumpjetattack',
      'advancedcombattacopsjumpjetattack',
      'jumpjetattack',
    )
  );
}

/** TacOps grappling enabled via flag or optional-rule aliases. */
export function grapplingEnabled(
  input: Pick<IPhysicalAttackInput, 'optionalRules' | 'tacOpsGrapplingEnabled'>,
): boolean {
  return (
    input.tacOpsGrapplingEnabled === true ||
    hasOptionalRule(
      input.optionalRules,
      'tacopsgrappling',
      'advancedcombattacopsgrappling',
      'grappling',
    )
  );
}

/** Resolves selected jump-jet attack leg from explicit selection or limb. */
export function selectedJumpJetAttackLeg(
  input: IPhysicalAttackInput,
): JumpJetAttackSelectedLeg {
  if (input.jumpJetAttackSelectedLeg) return input.jumpJetAttackSelectedLeg;
  return input.limb === 'leftLeg' ? 'left' : 'right';
}

/** Trip targets must be standing Mechs (entity targets). */
export function tripTargetIsMek(input: IPhysicalAttackInput): boolean {
  if (
    input.targetObjectType !== undefined &&
    input.targetObjectType !== 'entity'
  ) {
    return false;
  }
  return !explicitNonMekUnitType(input.targetUnitType);
}

/** Whether a trip limb is usable (explicit flag, hip, or location). */
export function tripLimbUsable(
  input: IPhysicalAttackInput,
  side: 'left' | 'right',
): boolean {
  const explicit =
    side === 'left' ? input.leftTripLimbUsable : input.rightTripLimbUsable;
  if (explicit !== undefined) return explicit;
  if (input.componentDamage.actuators[ActuatorType.HIP]) return false;
  const location = side === 'left' ? 'left_leg' : 'right_leg';
  return !attackerLocationDestroyed(input, location);
}

/** Maps trip eligibility reason codes onto physical-attack invalid reasons. */
export function mapTripInvalidReason(
  reasonCode: TripAttackInvalidReason | undefined,
): PhysicalAttackInvalidReason | undefined {
  switch (reasonCode) {
    case 'LegMissing':
      return 'LimbMissing';
    default:
      return reasonCode;
  }
}

/** Maps thrash eligibility reason codes onto physical-attack invalid reasons. */
export function mapThrashInvalidReason(
  reasonCode: ThrashAttackInvalidReason | undefined,
): PhysicalAttackInvalidReason | undefined {
  switch (reasonCode) {
    case 'InvalidExplicitTarget':
      return 'InvalidPhysicalTarget';
    default:
      return reasonCode;
  }
}

/** Maps jump-jet eligibility reason codes onto physical-attack invalid reasons. */
export function mapJumpJetAttackInvalidReason(
  reasonCode: JumpJetAttackInvalidReason | undefined,
): PhysicalAttackInvalidReason | undefined {
  switch (reasonCode) {
    case 'LegMissing':
      return 'LimbMissing';
    case 'TargetElevationNotInRange':
      return 'ElevationMismatch';
    case 'TargetNotDirectlyAheadOfFeet':
      return 'TargetNotDirectlyAhead';
    default:
      return reasonCode;
  }
}

/** Maps brush-off eligibility reason codes onto physical-attack invalid reasons. */
export function mapBrushOffInvalidReason(
  reasonCode: BrushOffAttackInvalidReason | undefined,
): PhysicalAttackInvalidReason | undefined {
  switch (reasonCode) {
    case 'InvalidArmSelection':
      return 'InvalidArmSelection';
    case 'InvalidTarget':
      return 'InvalidBrushOffTarget';
    case 'ArmMissing':
      return 'LimbMissing';
    case 'ArmWeaponFiredThisTurn':
      return 'WeaponFiredThisTurn';
    case 'TargetMakingDfa':
      return 'TargetMakingDFA';
    case 'InvalidExplicitTarget':
      return 'InvalidPhysicalTarget';
    default:
      return reasonCode;
  }
}

/** Maps grapple eligibility reason codes onto physical-attack invalid reasons. */
export function mapGrappleInvalidReason(
  reasonCode: GrappleAttackInvalidReason | undefined,
): PhysicalAttackInvalidReason | undefined {
  switch (reasonCode) {
    case 'ArmMissing':
      return 'LimbMissing';
    case 'ShoulderMissingOrDestroyed':
      return 'ShoulderDestroyed';
    default:
      return reasonCode;
  }
}
