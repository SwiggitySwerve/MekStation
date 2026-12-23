export type { UnitMovementType } from './types';
export { createMovementRecord } from './types';
export {
  applyActiveMPBoosters,
  applyJumpJetCriticalDamage,
  applyPartialWingJumpBonus,
  calculateRunMP,
  calculateSprintMP,
  createMovementCapability,
  getMaxMP,
  getSprintMPForCapability,
  getUnboostedRunMP,
  getHexMovementCost,
  getMovementStepCostBreakdown,
  calculatePathMovementCost,
  estimateMovementCost,
} from './calculations';
export type {
  IMovementCostContext,
  IMovementStepCostBreakdown,
} from './calculations';
export { movementModeForPath, movementModeForRange } from './mode';
export {
  resolveRuntimeMovementCapability,
  runtimeUnitHeightForMovement,
} from './runtimeCapability';
export {
  validateMovement,
  planMovement,
  canStand,
  calculateGroundPathMpCost,
  prepareGroundPathMpCost,
  getEnvironmentalMaxMP,
  getFacingChangeCost,
  getStandingCost,
  getValidDestinations,
} from './validation';
export {
  hasPendingStandaloneStandUp,
  jumpPostureBlockedReason,
  resolveStandingPostureAccounting,
} from './standaloneStandUp';
export type { IStandingPostureAccounting } from './standaloneStandUp';
export type {
  IGetValidDestinationsInput,
  IPlannedMovement,
  IValidateMovementInput,
} from './validation';
export {
  groundTurnOptionsKey,
  groundTurnRulesForUnit,
  resolveGroundTurnRules,
} from './groundTurnRules';
export type { IGroundTurnOptions, IGroundTurnRules } from './groundTurnRules';
export {
  getHullDownEntryCost,
  getHullDownExitCost,
  getProneHullDownEntryCost,
  getStandingHullDownEntryCost,
  hullDownSupportDestroyedReason,
  PRONE_HULL_DOWN_ENTRY_BASE_MP_COST,
  isMekStyleHullDownExitCapability,
  STANDING_HULL_DOWN_ENTRY_MP_COST,
} from './hullDownExit';
export {
  validateCommittedMovement,
  movementInvalidReasonFromValidation,
} from './commitValidation';
export type {
  ICommittedMovementValidationInput,
  CommittedMovementValidationResult,
} from './commitValidation';
export {
  calculateMovementHeat,
  calculateTMM,
  calculateAttackerMovementModifier,
} from './modifiers';
export { findPath } from './pathfinding';
export {
  isPlaceableWaypoint,
  placeableWaypointHexes,
  reachableEnvelopesByMode,
  remainingMpForMode,
  routeLeg,
  routeLegMemoized,
  routeLegMemoKey,
} from './intentRouting';
export type {
  IAffordableBudgetProjection,
  IPlaceableHexRequest,
  IRouteAnchor,
  IRouteLegRequest,
} from './intentRouting';
export {
  calculateManeuveringAceBipedLateralShiftCost,
  calculateManeuveringAceQuadLateralStepCost,
  canUseManeuveringAceBipedLateralShift,
  maneuveringAceLateralShiftDirection,
} from './lateralShift';
export { deriveReachableHexes } from './reachable';
export {
  AUTOMATIC_WIGE_LANDING_REASON,
  automaticWigeLandingContext,
  automaticWigeLandingRuntimePatch,
  withAutomaticWigeLandingProjection,
} from './automaticWigeLanding';
export { gridWithUnitOccupants } from './occupancy';
export { movementDeclarationLockInvalidState } from './declarationEligibility';
