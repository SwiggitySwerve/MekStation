/**
 * Facade for physical-attack restriction validation helpers.
 * Implementation lives in concern-scoped modules; keep this path stable for importers.
 */
export {
  chargeAttackerCapabilityRestriction,
  chargeAttackerMovementRestriction,
  chargeTargetClassRestriction,
  chargeTargetStateRestriction,
  normalizedOptionalRuleKey,
  optionalRuleEnabled,
} from './restrictionChargeValidationHelpers';
export {
  actuatorDestroyedAt,
  anyFrontLegDestroyed,
  anyKickLegDestroyed,
  anyPunchArmDestroyed,
  attackerHasWorkingThrashArmOrLeg,
  attackerLocationDestroyed,
  bothArmsCarryingCargo,
  eitherArmCarryingCargo,
  eitherZweihanderHandActuatorDestroyed,
  grappleSelectsLeft,
  grappleSelectsRight,
  armActuatorDown,
  selectedArmActuatorDestroyed,
  selectedArmCarryingCargo,
  selectedArmShieldRaised,
  selectedArmLocation,
  selectedBrushOffArm,
  selectedBrushOffArmMissing,
  selectedGrappleSide,
  selectedPunchArmDestroyed,
  zweihanderDeclarationRestriction,
} from './restrictionLimbValidationHelpers';
export {
  meleeWeaponArmRestriction,
  meleeWeaponExtendedRestriction,
  meleeWeaponFrameRestriction,
  meleeWeaponArcRestriction,
  meleeWeaponCarriedRestriction,
  meleeWeaponElevationRestriction,
  meleeWeaponIsArmMounted,
  meleeWeaponNeedsHand,
  meleeWeaponPriorActionRestriction,
} from './restrictionMeleeWeaponValidationHelpers';
export {
  grapplingEnabled,
  jumpJetAttackEnabled,
  mapBreakGrappleInvalidReason,
  mapBrushOffInvalidReason,
  mapGrappleInvalidReason,
  mapJumpJetAttackInvalidReason,
  mapThrashInvalidReason,
  mapTripInvalidReason,
  selectedJumpJetAttackLeg,
  tripAttackEnabled,
  tripLimbUsable,
  tripTargetIsMek,
} from './restrictionTacOpsValidationHelpers';
