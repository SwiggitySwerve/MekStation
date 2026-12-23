export type { UnitMovementType } from './types';

export {
  applyActiveMPBoosters,
  applyJumpJetCriticalDamage,
  applyPartialWingJumpBonus,
  calculateRunMP,
  createMovementCapability,
  getMaxMP,
  getSprintMPForCapability,
  getUnboostedRunMP,
  getHexMovementCost,
  getMovementStepCostBreakdown,
  calculatePathMovementCost,
} from './calculations';
export type { IMovementCostContext } from './calculations';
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
  hullDownSupportDestroyedReason,
  isMekStyleHullDownExitCapability,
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
export type { IRouteAnchor, IRouteLegRequest } from './intentRouting';
export {
  calculateManeuveringAceBipedLateralShiftCost,
  calculateManeuveringAceQuadLateralStepCost,
  maneuveringAceLateralShiftDirection,
} from './lateralShift';
export { deriveReachableHexes } from './reachable';
export {
  automaticWigeLandingContext,
  automaticWigeLandingRuntimePatch,
  withAutomaticWigeLandingProjection,
} from './automaticWigeLanding';
export { gridWithUnitOccupants } from './occupancy';
export { movementDeclarationLockInvalidState } from './declarationEligibility';
