/**
 * Enum Parser Registry
 *
 * Provides map-based parsing for BattleTech enum types.
 */

import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { ALL_ERAS, Era, isYearInEra } from '@/types/temporal/Era';

// =============================================================================
// Parsing Maps
// =============================================================================

/**
 * Tech base string to enum mapping
 * Per spec VAL-ENUM-004: Components must have binary tech base (IS or Clan)
 */
const TECH_BASE_MAP = new Map<string, TechBase>([
  ['CLAN', TechBase.CLAN],
  ['INNER_SPHERE', TechBase.INNER_SPHERE],
  ['INNER-SPHERE', TechBase.INNER_SPHERE],
  ['IS', TechBase.INNER_SPHERE],
  // MIXED/BOTH default to IS per spec
  ['BOTH', TechBase.INNER_SPHERE],
  ['MIXED', TechBase.INNER_SPHERE],
]);

/**
 * Rules level string to enum mapping
 */
const RULES_LEVEL_MAP = new Map<string, RulesLevel>([
  ['INTRODUCTORY', RulesLevel.INTRODUCTORY],
  ['STANDARD', RulesLevel.STANDARD],
  ['ADVANCED', RulesLevel.ADVANCED],
  ['EXPERIMENTAL', RulesLevel.EXPERIMENTAL],
  ['UNOFFICIAL', RulesLevel.EXPERIMENTAL],
]);

/**
 * Era string to enum mapping: the catalog's keys (`SUCCESSION_WARS` is the
 * one that is not an `Era` key) and every `Era` value a library save writes.
 */
const ERA_MAP = new Map<string, Era>([
  ...ALL_ERAS.map((era): [string, Era] => [era.toUpperCase(), era]),
  ['AGE_OF_WAR', Era.AGE_OF_WAR],
  ['AGE-OF-WAR', Era.AGE_OF_WAR],
  ['STAR_LEAGUE', Era.STAR_LEAGUE],
  ['STAR-LEAGUE', Era.STAR_LEAGUE],
  ['EARLY_SUCCESSION_WARS', Era.EARLY_SUCCESSION_WARS],
  ['EARLY-SUCCESSION-WARS', Era.EARLY_SUCCESSION_WARS],
  ['LATE_SUCCESSION_WARS', Era.LATE_SUCCESSION_WARS],
  ['LATE-SUCCESSION-WARS', Era.LATE_SUCCESSION_WARS],
  ['SUCCESSION_WARS', Era.LATE_SUCCESSION_WARS],
  ['RENAISSANCE', Era.RENAISSANCE],
  ['CLAN_INVASION', Era.CLAN_INVASION],
  ['CLAN-INVASION', Era.CLAN_INVASION],
  ['CIVIL_WAR', Era.CIVIL_WAR],
  ['CIVIL-WAR', Era.CIVIL_WAR],
  ['JIHAD', Era.JIHAD],
  ['DARK_AGE', Era.DARK_AGE],
  ['DARK-AGE', Era.DARK_AGE],
  ['ILCLAN', Era.IL_CLAN],
  ['IL_CLAN', Era.IL_CLAN],
  ['IL-CLAN', Era.IL_CLAN],
]);

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Generic map-based parser with default value
 */
function parseFromMap<T>(
  value: string,
  map: Map<string, T>,
  defaultValue: T,
): T {
  const normalized = value.toUpperCase().trim();
  return map.get(normalized) ?? defaultValue;
}

// =============================================================================
// Parser Functions
// =============================================================================

export const parseTechBase = (value: string): TechBase =>
  parseFromMap(value, TECH_BASE_MAP, TechBase.INNER_SPHERE);

export const parseRulesLevel = (value: string): RulesLevel =>
  parseFromMap(value, RULES_LEVEL_MAP, RulesLevel.STANDARD);

/**
 * The era a stored era string names, or undefined.
 * The catalog's `SUCCESSION_WARS` spans two eras, so the unit's year picks
 * Early Succession Wars (through 2900, `ERA_DEFINITIONS`) or Late.
 */
export function findEra(value: string, year?: number): Era | undefined {
  const key = value.toUpperCase().trim();
  if (
    key === 'SUCCESSION_WARS' &&
    year !== undefined &&
    isYearInEra(year, Era.EARLY_SUCCESSION_WARS)
  ) {
    return Era.EARLY_SUCCESSION_WARS;
  }
  return ERA_MAP.get(key);
}
