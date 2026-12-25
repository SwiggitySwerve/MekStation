/**
 * Piloting Skill Rolls (PSR) - Barrel Export
 * Exports all PSR types, resolution logic, and factory functions.
 */

// Types
export * from './types';

// Resolution logic
export { resolvePSR, resolveAllPSRs } from './resolution';
export {
  calculatePSRModifiers,
  type IPSRModifierCalculationInput,
  type IPSRResolutionOptions,
} from './modifierResolution';

// Factory functions
export { createDamagePSR, createLegDamagePSR } from './damageFactories';

export {
  createKickedPSR,
  createChargedPSR,
  createDFAAttackerPSR,
  createDFATargetPSR,
  createDominoEffectPSR,
  createPushedAsidePSR,
  createPushedPSR,
  createKickMissPSR,
  createChargeMissPSR,
  createDFAMissPSR,
} from './combatFactories';

export {
  createShutdownPSR,
  createStandingUpPSR,
  createRubblePSR,
  createBackwardLevelPSR,
  createRunningRoughTerrainPSR,
  createIcePSR,
  createEnteringWaterPSR,
  createExitingWaterPSR,
  createSkiddingPSR,
  createSwampBogDownPSR,
  createSwampUnstuckPSR,
  createAirMekLandingPSR,
  createBuildingCollapsePSR,
  createEnteringBuildingPSR,
} from './environmentFactories';

export {
  createRunningDamagedHipPSR,
  createSprintingWithBoosterPSR,
  createRunningDamagedGyroPSR,
  createControlledSideslipPSR,
  createFlankingAndTurningPSR,
  createMASCFailurePSR,
  createSuperchargerFailurePSR,
  getMASCOrSuperchargerFailureTargetNumber,
} from './systemFactories';

// Phase checks
export { checkPhaseDamagePSR } from './phaseChecks';
