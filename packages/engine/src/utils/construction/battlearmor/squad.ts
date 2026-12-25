/**
 * Battle Armor Squad Composition Utilities
 *
 * Handles squad size defaults, validation, and tech-base rules.
 *
 * Requirement: Squad Composition
 */

import type { TechBase } from '@/types/enums/TechBase';

import {
  BA_SQUAD_SIZE_MAX,
  BA_SQUAD_SIZE_MIN,
  BA_VALIDATION_RULES,
  defaultSquadSize,
} from '@/types/unit/BattleArmorInterfaces';

export interface SquadValidationResult {
  readonly isValid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

/** BLKBattleArmorFile.java:81-84, BattleArmor.java:1185-1197 (48fcb2f64). */
export function isValidBattleArmorSquadSize(squadSize: number): boolean {
  return (
    Number.isInteger(squadSize) &&
    squadSize >= BA_SQUAD_SIZE_MIN &&
    squadSize <= BA_SQUAD_SIZE_MAX
  );
}

/**
 * Validate squad size.
 * - Outside 1-6 is a hard error.
 * - Outside the tech-base default (4 IS / 5 Clan) is a warning only.
 */
export function validateSquadSize(
  squadSize: number,
  techBase: TechBase,
): SquadValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isValidBattleArmorSquadSize(squadSize)) {
    errors.push(
      `${BA_VALIDATION_RULES.VAL_BA_SQUAD}: Squad size ${squadSize} is outside legal range ${BA_SQUAD_SIZE_MIN}–${BA_SQUAD_SIZE_MAX}`,
    );
  } else {
    // Warn when non-standard for tech base
    const standard = defaultSquadSize(techBase);
    if (squadSize !== standard) {
      warnings.push(
        `${BA_VALIDATION_RULES.VAL_BA_SQUAD}: Non-standard squad size ${squadSize} for ${techBase} (standard is ${standard})`,
      );
    }
  }

  return { isValid: errors.length === 0, errors, warnings };
}
