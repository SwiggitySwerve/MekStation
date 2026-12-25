/**
 * Enum Parser Registry
 *
 * Provides map-based parsing for BattleTech enum types.
 * Replaces switch statements with extensible registry pattern.
 */

import type { WeightClass } from '@/types/enums/WeightClass';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { ALL_ERAS, Era, isYearInEra } from '@/types/temporal/Era';

import { getUnitIndexWeightClass } from './unitWeightClass';

// =============================================================================
// Type Definitions
// =============================================================================

/**
 * Registry for enum parsers
 */
interface IEnumParserRegistry {
  parseTechBase(value: string): TechBase;
  parseRulesLevel(value: string): RulesLevel;
  parseEra(value: string): Era;
  getWeightClass(tonnage: number): WeightClass;
}

// =============================================================================
// Parsing Maps (Open for extension via registration)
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
// Registry Implementation
// =============================================================================

/**
 * Enum Parser Registry implementation
 * Uses map-based lookups instead of switch statements (OCP compliant)
 */
class EnumParserRegistryImpl implements IEnumParserRegistry {
  parseTechBase = (value: string): TechBase => {
    return parseFromMap(value, TECH_BASE_MAP, TechBase.INNER_SPHERE);
  };

  parseRulesLevel = (value: string): RulesLevel => {
    return parseFromMap(value, RULES_LEVEL_MAP, RulesLevel.STANDARD);
  };

  parseEra = (value: string): Era => {
    return findEra(value) ?? Era.LATE_SUCCESSION_WARS;
  };

  getWeightClass = (tonnage: number): WeightClass => {
    return getUnitIndexWeightClass(tonnage);
  };
}

// =============================================================================
// Singleton Export
// =============================================================================

const enumParserRegistryFactory: SingletonFactory<EnumParserRegistryImpl> =
  createSingleton((): EnumParserRegistryImpl => new EnumParserRegistryImpl());

function getEnumParserRegistry(): IEnumParserRegistry {
  return enumParserRegistryFactory.get();
}

// =============================================================================
// Convenience Exports (direct parser functions)
// =============================================================================

export const parseTechBase = (value: string): TechBase =>
  getEnumParserRegistry().parseTechBase(value);

export const parseRulesLevel = (value: string): RulesLevel =>
  getEnumParserRegistry().parseRulesLevel(value);

const parseEra = (value: string): Era =>
  getEnumParserRegistry().parseEra(value);

/**
 * The era a stored era string names, or undefined (where `parseEra` defaults).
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

export const getWeightClass = (tonnage: number): WeightClass =>
  getEnumParserRegistry().getWeightClass(tonnage);
