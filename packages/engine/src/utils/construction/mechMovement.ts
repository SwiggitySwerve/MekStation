/** Pure Mech running arithmetic; callers supply already-adjusted walk MP. */

const BASE_RUN_MULTIPLIER = 1.5;

/** MegaMek 48fcb2f64 Mek.java:1938-1983. Normal atmosphere, intact wing. */
export function getPartialWingJumpWeightClassBonus(tonnage: number): number {
  return tonnage <= 55 ? 2 : 1;
}

/** Whether a stated jump MP is `jets` plus what a partial wing adds to them. */
export function jumpCountsWing(
  jets: number,
  stated: number,
  tonnage: number,
): boolean {
  return (
    jets > 0 && jets + getPartialWingJumpWeightClassBonus(tonnage) === stated
  );
}

/** True for hardened armor, in catalog or display spelling. */
export function isHardenedArmor(armorType?: string): boolean {
  return armorType?.toLowerCase() === 'hardened';
}

export interface IMechRunModifiers {
  readonly masc?: boolean;
  readonly supercharger?: boolean;
  readonly hardenedArmor?: boolean;
}

/**
 * MegaMek 48fcb2f64: Entity.getRunMP:4015-4016;
 * MPBoosters.calculateRunMP:79-86; Mek.getRunMP:1748-1761.
 * Preserve each caller's walk adjustment and nonpositive-input policy.
 */
export function calculateMechRunMP(
  walkMP: number,
  {
    masc = false,
    supercharger = false,
    hardenedArmor = false,
  }: IMechRunModifiers = {},
): number {
  const runMP =
    masc && supercharger
      ? Math.ceil(walkMP * 2.5)
      : masc || supercharger
        ? walkMP * 2
        : Math.ceil(walkMP * BASE_RUN_MULTIPLIER);
  return hardenedArmor ? Math.max(0, runMP - 1) : runMP;
}

export interface MovementModifiers {
  /** Bonus added to the base run multiplier. */
  runMultiplierBonus: number;
  /** Walk MP added before the run multiplier applies. */
  flatMPBonus: number;
}

/**
 * Run MP with the 'Mech's enhancements working, or undefined without any.
 * Hot TSM raises the walk MP itself (MegaMek 48fcb2f64, BipedMek.java:189-199),
 * so it is added before the run rule multiplies and rounds up.
 */
export function calculateMaxRunMPWithModifiers(
  walkMP: number,
  modifiers: MovementModifiers,
  armorType?: string,
): number | undefined {
  if (walkMP <= 0) return 0;
  if (modifiers.runMultiplierBonus === 0 && modifiers.flatMPBonus === 0) {
    return undefined;
  }
  return calculateMechRunMP(walkMP + modifiers.flatMPBonus, {
    masc: modifiers.runMultiplierBonus > 0,
    supercharger: modifiers.runMultiplierBonus > 0.5,
    hardenedArmor: isHardenedArmor(armorType),
  });
}
