/**
 * Award System Types
 *
 * Export barrel for award-related type definitions and utilities.
 */

// Core interfaces and enums
export {
  AwardRarity,
  AwardCategory,
  CriteriaType,
  type IAward,
  type IPilotAward,
  type IPilotCombatStats,
  type IPilotCareerStats,
  type IPilotStats,
  type IAwardCheckResult,
  createEmptyCombatStats,
  createEmptyCareerStats,
  calculateProgress,
  getRarityColor,
  getRarityBackground,
} from './AwardInterfaces';

// Award catalog and definitions
export { AWARD_CATALOG, getAwardById } from './AwardCatalog';

// Icon components and utilities are in @/components/award/awardIcons
