/**
 * The Core rules a player can switch on as house rules, as ids in
 * `config.optionalRules`. Total Warfare applies without them.
 */

export const CORE_LEG_DAMAGE = 'core_leg_damage';
export const CORE_IMMOBILE_CHARGE = 'core_immobile_charge';
export const CORE_SEATBELT = 'core_seatbelt';
export const CORE_WATER = 'core_water';
export const CORE_ARTILLERY = 'core_artillery';
export const CORE_STANDING_UP = 'core_standing_up';
export const CORE_LEG_ROLLS = 'core_leg_rolls';
export const CORE_LEGLESS_IMMOBILE = 'core_legless_immobile';

/** Whether a destroyed hip costs 1 MP and a 'Mech short a leg can still run. */
export function usesCoreLegDamage(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_LEG_DAMAGE) ?? false;
}

/** Whether a charge or death from above counts an immobile target's piloting as 4. */
export function usesCoreImmobileCharge(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_IMMOBILE_CHARGE) ?? false;
}

/** Whether the Core seatbelt check applies. */
export function usesCoreSeatbelt(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_SEATBELT) ?? false;
}

/** Whether artillery past one map sheet gets +4 to hit, as direct fire does. */
export function usesCoreArtillery(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_ARTILLERY) ?? false;
}

/** Whether a try to stand up gets -1 to its piloting roll. */
export function usesCoreStandingUp(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_STANDING_UP) ?? false;
}

/** Whether actuator hits call for one piloting roll per leg and phase. */
export function usesCoreLegRolls(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_LEG_ROLLS) ?? false;
}

/** Whether a 'Mech with too few legs left to move is an immobile target. */
export function usesCoreLeglessImmobile(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_LEGLESS_IMMOBILE) ?? false;
}

/** Whether the Core water rules apply. */
export function usesCoreWater(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_WATER) ?? false;
}
