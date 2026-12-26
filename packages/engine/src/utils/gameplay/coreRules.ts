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
export const CORE_BREACHED_LEG = 'core_breached_leg';
export const CORE_STRIKE_PRONE = 'core_strike_prone';
export const CORE_LARGE_IN_MELEE = 'core_large_in_melee';
export const CORE_SHIELD_BLOWS = 'core_shield_blows';
export const CORE_JAM_CLEARING = 'core_jam_clearing';
export const CORE_AUTOCANNON_HITS = 'core_autocannon_hits';
export const CORE_FLAMERS = 'core_flamers';
export const CORE_ANTI_MISSILE = 'core_anti_missile';
export const CORE_C3_UNDER_ECM = 'core_c3_under_ecm';
export const CORE_PROBE_SMOKE = 'core_probe_smoke';
export const CORE_PROBE_ECM = 'core_probe_ecm';
export const CORE_CONSCIOUSNESS = 'core_consciousness';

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

/** Whether a leg with a hole in it, where air matters, counts as lost. */
export function usesCoreBreachedLeg(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_BREACHED_LEG) ?? false;
}

/** Whether a hand weapon reaches a prone 'Mech on the attacker's own level. */
export function usesCoreStrikeProne(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_STRIKE_PRONE) ?? false;
}

/** Whether a large target gets its -1 in melee too. */
export function usesCoreLargeInMelee(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_LARGE_IN_MELEE) ?? false;
}

/** Whether shields strengthen punches and take a charger's own damage. */
export function usesCoreShieldBlows(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_SHIELD_BLOWS) ?? false;
}

/** Whether a unit that clears a jammed Rotary autocannon may still attack. */
export function usesCoreJamClearing(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_JAM_CLEARING) ?? false;
}

/** Whether the first critical hit on an autocannon leaves it working. */
export function usesCoreAutocannonHits(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_AUTOCANNON_HITS) ?? false;
}

/** Whether a flamer heats its target besides damaging it. */
export function usesCoreFlamers(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_FLAMERS) ?? false;
}

/** Whether an anti-missile system stops two salvos a turn. */
export function usesCoreAntiMissile(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_ANTI_MISSILE) ?? false;
}

/** Whether C3 under enemy ECM still gives half its help. */
export function usesCoreC3UnderEcm(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_C3_UNDER_ECM) ?? false;
}

/** Whether a wounded pilot rolls once at the end of the phase to stay awake. */
export function usesCoreConsciousness(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_CONSCIOUSNESS) ?? false;
}

/** Whether the Core water rules apply. */
export function usesCoreWater(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(CORE_WATER) ?? false;
}
