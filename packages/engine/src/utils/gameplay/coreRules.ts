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

/** The reader of one house rule: whether the game lists its id. */
function houseRule(id: string) {
  return (optionalRules: readonly string[] | undefined): boolean =>
    optionalRules?.includes(id) ?? false;
}

/** Whether a destroyed hip costs 1 MP and a 'Mech short a leg can still run. */
export const usesCoreLegDamage = houseRule(CORE_LEG_DAMAGE);

/** Whether a charge or death from above counts an immobile target's piloting as 4. */
export const usesCoreImmobileCharge = houseRule(CORE_IMMOBILE_CHARGE);

/** Whether the Core seatbelt check applies. */
export const usesCoreSeatbelt = houseRule(CORE_SEATBELT);

/** Whether artillery past one map sheet gets +4 to hit, as direct fire does. */
export const usesCoreArtillery = houseRule(CORE_ARTILLERY);

/** Whether a try to stand up gets -1 to its piloting roll. */
export const usesCoreStandingUp = houseRule(CORE_STANDING_UP);

/** Whether actuator hits call for one piloting roll per leg and phase. */
export const usesCoreLegRolls = houseRule(CORE_LEG_ROLLS);

/** Whether a 'Mech with too few legs left to move is an immobile target. */
export const usesCoreLeglessImmobile = houseRule(CORE_LEGLESS_IMMOBILE);

/** Whether a leg with a hole in it, where air matters, counts as lost. */
export const usesCoreBreachedLeg = houseRule(CORE_BREACHED_LEG);

/** Whether a hand weapon reaches a prone 'Mech on the attacker's own level. */
export const usesCoreStrikeProne = houseRule(CORE_STRIKE_PRONE);

/** Whether a large target gets its -1 in melee too. */
export const usesCoreLargeInMelee = houseRule(CORE_LARGE_IN_MELEE);

/** Whether shields strengthen punches and take a charger's own damage. */
export const usesCoreShieldBlows = houseRule(CORE_SHIELD_BLOWS);

/** Whether a unit that clears a jammed Rotary autocannon may still attack. */
export const usesCoreJamClearing = houseRule(CORE_JAM_CLEARING);

/** Whether the first critical hit on an autocannon leaves it working. */
export const usesCoreAutocannonHits = houseRule(CORE_AUTOCANNON_HITS);

/** Whether a flamer heats its target besides damaging it. */
export const usesCoreFlamers = houseRule(CORE_FLAMERS);

/** Whether an anti-missile system stops two salvos a turn. */
export const usesCoreAntiMissile = houseRule(CORE_ANTI_MISSILE);

/** Whether C3 under enemy ECM still gives half its help. */
export const usesCoreC3UnderEcm = houseRule(CORE_C3_UNDER_ECM);

/** Whether a wounded pilot rolls once at the end of the phase to stay awake. */
export const usesCoreConsciousness = houseRule(CORE_CONSCIOUSNESS);

/** Whether the Core water rules apply. */
export const usesCoreWater = houseRule(CORE_WATER);
