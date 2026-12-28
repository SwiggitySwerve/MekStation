/**
 * Game Resolution Services
 * Shared logic for game outcomes and damage assessment.
 * Used by both quick games and campaign games.
 */

export {
  calculateGameOutcome,
  calculateCombatStats,
  type IGameOutcome,
  type ICombatStats,
} from './GameOutcomeCalculator';

export { assessUnitDamage } from './DamageCalculator';
