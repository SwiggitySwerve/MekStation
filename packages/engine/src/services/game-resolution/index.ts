/**
 * Game Resolution Services
 * Shared logic for game outcomes and damage assessment.
 * Used by both quick games and campaign games.
 */

// Game Outcome Calculator
export {
  calculateGameOutcome,
  calculateOutcomeFromEvents,
  calculateCombatStats,
  isGameEnded,
  determineWinner,
  type VictoryReason,
  type IGameOutcome,
  type ICombatStats,
  type IOutcomeCalculationInput,
} from './GameOutcomeCalculator';

// Damage Calculator
export {
  calculateDamagePercent,
  assessUnitDamage,
  getLocationDamage,
  estimateRepairCost,
  needsCriticalRepair,
  estimateRepairTime,
  isSalvageable,
  DAMAGE_THRESHOLDS,
  MECH_LOCATIONS,
  type UnitCombatStatus,
  type IDamageAssessment,
  type ILocationDamage,
} from './DamageCalculator';
