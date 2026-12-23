/**
 * Game Resolution Services
 * Shared logic for game outcomes and damage assessment.
 * Used by both quick games and campaign games.
 */

// Game Outcome Calculator
export {
  calculateGameOutcome,
  calculateCombatStats,
  type IGameOutcome,
  type ICombatStats,
} from './GameOutcomeCalculator';

// Damage Calculator
export { assessUnitDamage } from './DamageCalculator';
