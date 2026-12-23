/**
 * The failure tables for MASC and Supercharger checks, owned in one place.
 *
 * MegaMek 48fcb2f64: a failed Supercharger check rolls 2d6 on the hits table
 * (`TWRulesEquipment.getMascSuperChargerFailureHits`, L259-L285) and takes that
 * many engine criticals (`Entity.java` L16570-L16580). A failed MASC check puts
 * one slot per leg in the crit list (`TWRulesEquipment.doMascFailureCrits`,
 * L299-L312); the hits roll is not used for MASC.
 */

/** Engine criticals for a Supercharger failure's hits roll (2d6 total). */
export function superchargerEngineHitsFromRoll(roll: number): number {
  if (roll <= 7) return 0;
  if (roll <= 9) return 1;
  if (roll <= 11) return 2;
  return 3;
}

/** True for MASC, however the unit's data spells it (ISMASC, CLMASC). */
export function isMASCName(componentName: string): boolean {
  return /masc$/i.test(componentName.trim());
}

/** True for a Supercharger, however the unit's data spells it. */
export function isSuperchargerName(componentName: string): boolean {
  return componentName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .includes('supercharger');
}
