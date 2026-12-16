/**
 * Pure editor rules for the infantry secondary weapon pick, its per-squad
 * default count and the Troopers / Squad refusal.
 *
 * @spec openspec/specs/infantry-unit-system/spec.md
 */
import type { InfantryState } from '@/stores/infantryState';
import type { IInfantryWeaponEntry } from '@/types/unit/InfantryInterfaces';

import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import { secondaryWeaponCount as countSecondaryWeapons } from '@/utils/construction/infantry/platoonComposition';
import { resolveInfantryConstructionLimits } from '@/utils/construction/infantry/validation';
import { INFANTRY_WEAPON_TABLE } from '@/utils/construction/infantry/weaponTable';

/**
 * The validator's secondary weapons per squad maximum for this editor state
 * (`resolveInfantryConstructionLimits`, MegaMek 48fcb2f64
 * TestInfantry.java:365-394), or `undefined` when the effective motive cannot
 * be resolved and no limit is available.
 */
export function editorSecondaryWeaponLimit(
  state: InfantryState,
): number | undefined {
  const facts = resolveEffectiveInfantryFacts(state);
  if (!facts.motion.ok) return undefined;
  return resolveInfantryConstructionLimits(
    facts.motion.motiveType,
    facts.specializations,
    facts.augmentations,
  ).maxSecondaryWeapons;
}

/** Editor default per squad for a new pick, capped at the validator maximum. */
export function editorSecondaryDefault(
  troopersPerSquad: number,
  ratio: number,
  limit: number | undefined,
): number {
  const derived = countSecondaryWeapons(troopersPerSquad, ratio);
  return limit === undefined ? derived : Math.min(derived, limit);
}

/**
 * Editor policy: a pick whose default count is 0 per squad is refused, since a
 * secondary with 0 per squad is not saved (`BlkExportInfantry`, library
 * projection) and would vanish on reopen.
 */
export function secondaryPickRefusal(
  weapon: IInfantryWeaponEntry,
  troopersPerSquad: number,
  limit?: number,
): string | undefined {
  if (limit === 0) {
    return (
      'This platoon allows no secondary weapons (maximum 0 per squad for its ' +
      'motive, specialization and augmentations).'
    );
  }
  if (editorSecondaryDefault(troopersPerSquad, weapon.secondaryRatio, limit)) {
    return undefined;
  }
  return weapon.secondaryRatio > 0
    ? `${weapon.name} needs at least ${weapon.secondaryRatio} troopers per squad ` +
        `(1 per ${weapon.secondaryRatio}); this squad has ${troopersPerSquad}. ` +
        'Add troopers or choose another weapon.'
    : `${weapon.name} has no editor secondary ratio, so it cannot be added as a secondary weapon.`;
}

/**
 * Each secondary weapon needs at least one trooper of the squad (MegaMek
 * 48fcb2f64 TestInfantry.java:191-210, crew requirement at least 1), so a squad
 * smaller than the stored per-squad count is refused rather than changing the
 * count.
 */
export function troopersPerSquadRefusal(
  troopersPerSquad: number,
  secondaryWeapon: string | undefined,
  secondaryWeaponCount: number,
): string | undefined {
  if (!secondaryWeapon || troopersPerSquad >= secondaryWeaponCount) {
    return undefined;
  }
  return (
    `Troopers / Squad cannot be fewer than ${secondaryWeaponCount}: each squad ` +
    `carries ${secondaryWeaponCount} secondary weapons, and each needs a trooper. ` +
    'Clear the secondary weapon first to use a smaller squad.'
  );
}

/** States the editor default when it differs from the stored per-squad count. */
export function secondaryCountNote(
  secondaryWeaponId: string | undefined,
  secondaryWeaponCount: number,
  troopersPerSquad: number,
  limit?: number,
): string | undefined {
  const entry = INFANTRY_WEAPON_TABLE.find(
    (weapon) => weapon.id === secondaryWeaponId,
  );
  if (!entry) return undefined;
  const fallback = editorSecondaryDefault(
    troopersPerSquad,
    entry.secondaryRatio,
    limit,
  );
  if (fallback === secondaryWeaponCount) return undefined;
  const capped =
    limit !== undefined &&
    countSecondaryWeapons(troopersPerSquad, entry.secondaryRatio) > limit;
  return (
    `Stored count kept; the editor default for ${troopersPerSquad} ` +
    `troopers per squad is ${fallback}` +
    (capped ? ` (maximum ${limit} per squad).` : '.')
  );
}
