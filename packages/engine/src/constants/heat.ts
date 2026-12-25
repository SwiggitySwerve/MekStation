/**
 * Heat Constants — Single Source of Truth
 *
 * BattleTech canonical heat scale thresholds and effects.
 * All heat-related thresholds across the codebase MUST reference these constants.
 *
 * Based on TotalWarfare / TechManual heat effects table + MegaMek canonical values.
 */

// Standard Mek engine, MegaMek 48fcb2f64 Engine.java:699-755 and
// Mek.java:1791-1795. Motive and equipment modifiers belong to calculateMovementHeat.
export const WALK_HEAT = 1;
export const RUN_HEAT = 2;
export const EVADE_HEAT_BONUS = 2;
export const SPRINT_HEAT = 3;
export const JUMP_HEAT = 3;
/** For each try to stand up, on top of the move: TWRulesHeat.java:52. */
export const STAND_UP_HEAT = 1;

/** Legacy session default when the unit has no recorded sink count. */
export const BASE_HEAT_SINKS = 10;

/**
 * Heat thresholds that trigger negative effects on a BattleMech.
 * Values represent cumulative heat points.
 */
export const HEAT_THRESHOLDS = {
  /** Movement penalty applies: floor(heat/5) MP reduction */
  MOVEMENT_PENALTY: 5,
  /** +1 to-hit penalty threshold */
  TO_HIT_1: 8,
  /** +2 to-hit penalty threshold */
  TO_HIT_2: 13,
  /** Shutdown checks begin (TN = 4 + floor((heat-14)/4)*2) */
  SHUTDOWN_CHECK: 14,
  /** Pilot heat damage begins (1 point, requires life support damage) */
  PILOT_DAMAGE_1: 15,
  /** +3 to-hit penalty threshold */
  TO_HIT_3: 17,
  /** Ammo explosion checks begin (TN=4) */
  AMMO_EXPLOSION_1: 19,
  /** Ammo explosion TN=6 */
  AMMO_EXPLOSION_2: 23,
  /** +4 to-hit penalty threshold */
  TO_HIT_4: 24,
  /** Pilot heat damage increases (2 points, requires life support damage) */
  PILOT_DAMAGE_2: 25,
  /** Ammo explosion TN=8 */
  AMMO_EXPLOSION_3: 28,
  /** Automatic shutdown — no roll allowed */
  AUTO_SHUTDOWN: 30,
} as const;

/**
 * Maximum heat a 'Mech can accumulate before automatic shutdown.
 */
export const MAX_HEAT = 30;

/**
 * Engine critical hit heat generation: +5 heat per engine hit per turn.
 */
export const ENGINE_HIT_HEAT = 5;

/**
 * Heat added in the heat phase by engine critical hits.
 * Single owner for the interactive session and the simulation runner.
 *
 * MegaMek 48fcb2f64 Mek.java:2242-2254 (getEngineCritHeat): 5 per engine
 * critical only while the engine is running (`!isShutDown()`, Mek.java:2247).
 * HeatResolver.java:363 applies it before the startup/shutdown step, so the
 * shutdown state is the one held when the heat phase begins.
 */
export function getEngineCriticalHeat(
  engineHits: number,
  shutdown: boolean,
): number {
  return shutdown ? 0 : engineHits * ENGINE_HIT_HEAT;
}

/** Stealth armor heat: 10 a turn while on (ArmorType.java:68, 48fcb2f64a1b). */
export const STEALTH_ARMOR_HEAT = 10;

// =============================================================================
// To-Hit Penalty Table
// =============================================================================

/**
 * Canonical to-hit penalty brackets from heat level.
 * Used by toHit.ts calculateHeatModifier().
 *
 * +1 at heat 8, +2 at heat 13, +3 at heat 17, +4 at heat 24
 */
export const HEAT_TO_HIT_TABLE: readonly {
  minHeat: number;
  maxHeat: number;
  modifier: number;
}[] = [
  { minHeat: 0, maxHeat: 7, modifier: 0 },
  { minHeat: 8, maxHeat: 12, modifier: 1 },
  { minHeat: 13, maxHeat: 16, modifier: 2 },
  { minHeat: 17, maxHeat: 23, modifier: 3 },
  { minHeat: 24, maxHeat: Infinity, modifier: 4 },
];

// =============================================================================
// Shutdown/Startup Formulas
// =============================================================================

/**
 * Calculate shutdown avoidance target number.
 * TN = 4 + floor((heat - threshold) / 4) * 2
 *
 * At heat 30+, shutdown is automatic (returns Infinity).
 *
 * @param heat - Current heat level
 * @param targetNumberModifier - Heat-check target-number modifier (default 0)
 * @returns Target number for 2d6 roll, or Infinity for auto-shutdown
 */
export function getShutdownTN(
  heat: number,
  targetNumberModifier: number = 0,
): number {
  if (heat >= HEAT_THRESHOLDS.AUTO_SHUTDOWN) return Infinity;
  if (heat < HEAT_THRESHOLDS.SHUTDOWN_CHECK) return 0; // No check needed
  return (
    4 +
    Math.floor((heat - HEAT_THRESHOLDS.SHUTDOWN_CHECK) / 4) * 2 +
    targetNumberModifier
  );
}

/**
 * Calculate startup target number (same formula as shutdown).
 *
 * @param heat - Current heat level
 * @param targetNumberModifier - Heat-check target-number modifier (default 0)
 * @returns Target number for 2d6 roll
 */
export function getStartupTN(
  heat: number,
  targetNumberModifier: number = 0,
): number {
  // Startup uses same formula but can always be attempted (even at 30+)
  if (heat < HEAT_THRESHOLDS.SHUTDOWN_CHECK) {
    return 4 + targetNumberModifier; // Base TN if somehow below threshold
  }
  return (
    4 +
    Math.floor((heat - HEAT_THRESHOLDS.SHUTDOWN_CHECK) / 4) * 2 +
    targetNumberModifier
  );
}

// =============================================================================
// Ammo Explosion TN Table
// =============================================================================

/**
 * Ammo explosion avoidance target numbers by heat level.
 * Roll 2d6 >= TN to avoid explosion.
 *
 * Heat 19-22: TN 4
 * Heat 23-27: TN 6
 * Heat 28+:   TN 8 — the standard scale still rolls at 30+; there is no
 *             automatic explosion (MegaMek 48fcb2f64 HeatResolver.java:805-806).
 */
export const AMMO_EXPLOSION_TN_TABLE: readonly {
  minHeat: number;
  maxHeat: number;
  tn: number;
}[] = [
  { minHeat: 19, maxHeat: 22, tn: 4 },
  { minHeat: 23, maxHeat: 27, tn: 6 },
  { minHeat: 28, maxHeat: Infinity, tn: 8 },
];

/**
 * Optional MaxTech/TacOps heat scale: +2 to the ammunition avoid number at
 * each of heat 35, 40 and 45 (HeatResolver.java:807-811).
 */
const MAXTECH_AMMO_EXPLOSION_STEP_HEATS: readonly number[] = [35, 40, 45];

/**
 * Get ammo explosion avoidance TN for a given heat level.
 *
 * @param heat - Current heat level
 * @param targetNumberModifier - Heat-check target-number modifier (default 0)
 * @param maxTechHeatScale - Optional MaxTech heat scale is in play
 * @returns TN for 2d6 roll, or 0 for no check needed
 */
export function getAmmoExplosionTN(
  heat: number,
  targetNumberModifier: number = 0,
  maxTechHeatScale: boolean = false,
): number {
  const entry = AMMO_EXPLOSION_TN_TABLE.find(
    (candidate) => heat >= candidate.minHeat && heat <= candidate.maxHeat,
  );
  if (!entry) return 0; // No check needed
  const maxTechSteps = maxTechHeatScale
    ? MAXTECH_AMMO_EXPLOSION_STEP_HEATS.filter((step) => heat >= step).length
    : 0;
  return entry.tn + maxTechSteps * 2 + targetNumberModifier;
}

// =============================================================================
// Movement Penalty
// =============================================================================

/**
 * Calculate heat-induced movement penalty.
 * MP reduction = floor(heat / 5)
 *
 * @param heat - Current heat level
 * @returns Number of MP to subtract (always >= 0)
 */
export function getHeatMovementPenalty(heat: number): number {
  if (heat < HEAT_THRESHOLDS.MOVEMENT_PENALTY) return 0;
  return Math.floor(heat / 5);
}

// =============================================================================
// To-Hit Penalty
// =============================================================================

/**
 * Get heat-induced to-hit modifier.
 *
 * @param heat - Current heat level
 * @returns To-hit modifier (0 to +4)
 */
export function getHeatToHitModifier(heat: number): number {
  const entry = HEAT_TO_HIT_TABLE.find(
    (t) => heat >= t.minHeat && heat <= t.maxHeat,
  );
  return entry?.modifier ?? 0;
}

// =============================================================================
// Pilot Heat Damage
// =============================================================================

/**
 * Get pilot heat damage for the current heat level.
 * Requires life support to be damaged (>=1 hit).
 *
 * Heat 15-24: 1 point
 * Heat 25+:   2 points
 *
 * @param heat - Current heat level
 * @param lifeSupportHits - Number of life support hits (0-2)
 * @returns Damage points to the pilot (0, 1, or 2)
 */
export function getPilotHeatDamage(
  heat: number,
  lifeSupportHits: number,
): number {
  if (lifeSupportHits <= 0) return 0;
  if (heat >= HEAT_THRESHOLDS.PILOT_DAMAGE_2) return 2;
  if (heat >= HEAT_THRESHOLDS.PILOT_DAMAGE_1) return 1;
  return 0;
}

/**
 * Get the optional MaxTech heat-scale pilot damage avoidance target number.
 *
 * This is separate from default damaged-life-support heat damage: default
 * heat damage is threshold-based, while the optional MaxTech high-heat rule
 * rolls to avoid 1 pilot damage at heat 32+.
 *
 * @param heat - Current heat level
 * @param targetNumberModifier - Heat-check target-number modifier (default 0)
 * @returns TN for 2d6 roll, or 0 for no optional check needed
 */
export function getMaxTechPilotHeatDamageAvoidTN(
  heat: number,
  targetNumberModifier: number = 0,
): number {
  if (heat >= 47) return 12 + targetNumberModifier;
  if (heat >= 39) return 10 + targetNumberModifier;
  if (heat >= 32) return 8 + targetNumberModifier;
  return 0;
}

/**
 * Get the optional MaxTech heat-scale critical damage avoidance target number.
 *
 * MegaMek's MaxTech heat resolver checks this separately from pilot heat
 * damage: heat 36+ risks one random-location critical, with a harder avoid
 * roll at heat 44+.
 *
 * @param heat - Current heat level
 * @param targetNumberModifier - Heat-check target-number modifier (default 0)
 * @returns TN for 2d6 roll, or 0 for no optional check needed
 */
export function getMaxTechHeatCriticalDamageAvoidTN(
  heat: number,
  targetNumberModifier: number = 0,
): number {
  if (heat >= 44) return 10 + targetNumberModifier;
  if (heat >= 36) return 8 + targetNumberModifier;
  return 0;
}

// =============================================================================
// Heat Display Thresholds (UI)
// =============================================================================

/**
 * Thresholds for heat bar color display in UI components.
 * Maps heat levels to severity colors.
 */
export const HEAT_DISPLAY_THRESHOLDS = {
  /** Green zone - safe */
  SAFE: 0,
  /** Yellow-400 zone - caution */
  CAUTION: 8,
  /** Yellow-500 zone - warning */
  WARNING: 13,
  /** Orange zone - danger */
  DANGER: 17,
  /** Red-500 zone - critical */
  CRITICAL: 23,
  /** Red-600 zone - shutdown imminent */
  SHUTDOWN: 30,
} as const;

// =============================================================================
// Heat Effect Descriptions (UI)
// =============================================================================

/**
 * Human-readable descriptions of heat effects at various thresholds.
 */
export const HEAT_EFFECTS: Record<number, string> = {
  [HEAT_THRESHOLDS.TO_HIT_1]: '+1 to-hit penalty',
  [HEAT_THRESHOLDS.TO_HIT_2]: '+2 to-hit penalty',
  [HEAT_THRESHOLDS.SHUTDOWN_CHECK]: 'Shutdown check begins',
  [HEAT_THRESHOLDS.PILOT_DAMAGE_1]: 'Pilot heat damage (1 pt)',
  [HEAT_THRESHOLDS.TO_HIT_3]: '+3 to-hit penalty',
  [HEAT_THRESHOLDS.AMMO_EXPLOSION_1]: 'Ammo explosion risk (TN 4)',
  [HEAT_THRESHOLDS.AMMO_EXPLOSION_2]: 'Ammo explosion risk (TN 6)',
  [HEAT_THRESHOLDS.TO_HIT_4]: '+4 to-hit penalty',
  [HEAT_THRESHOLDS.PILOT_DAMAGE_2]: 'Pilot heat damage (2 pts)',
  [HEAT_THRESHOLDS.AMMO_EXPLOSION_3]: 'Ammo explosion risk (TN 8)',
  [HEAT_THRESHOLDS.AUTO_SHUTDOWN]: 'Automatic shutdown',
};

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Get the appropriate Tailwind background color class for a heat level.
 * @param heat - Current heat level
 * @returns Tailwind background color class
 */
export function getHeatColorClass(heat: number): string {
  if (heat >= HEAT_DISPLAY_THRESHOLDS.SHUTDOWN) return 'bg-red-600';
  if (heat >= HEAT_DISPLAY_THRESHOLDS.CRITICAL) return 'bg-red-500';
  if (heat >= HEAT_DISPLAY_THRESHOLDS.DANGER) return 'bg-orange-500';
  if (heat >= HEAT_DISPLAY_THRESHOLDS.WARNING) return 'bg-yellow-500';
  if (heat >= HEAT_DISPLAY_THRESHOLDS.CAUTION) return 'bg-yellow-400';
  return 'bg-green-500';
}

/**
 * The heat effects in force at a heat level, one of each kind: a higher step
 * replaces the lower ones. Pilot heat damage is listed only with a life support
 * hit. Heat takes walking MP, and running follows it; jumping keeps its MP
 * (MegaMek 48fcb2f64 Entity.java:3940, 3967-3986).
 *
 * @param heat - Current heat level
 * @param lifeSupportHits - Number of life support hits (0-2)
 * @param slowed - Whether heat slows the unit; aircraft keep their thrust
 *   (Aero.java:471-520)
 * @returns Array of effect descriptions
 */
export function getActiveHeatEffects(
  heat: number,
  lifeSupportHits: number = 0,
  slowed: boolean = true,
): string[] {
  const ammoTN = getAmmoExplosionTN(heat);
  const pilotDamage = getPilotHeatDamage(heat, lifeSupportHits);
  const toHit = getHeatToHitModifier(heat);
  const lostMP = slowed ? getHeatMovementPenalty(heat) : 0;
  const automatic = heat >= HEAT_THRESHOLDS.AUTO_SHUTDOWN;
  return [
    automatic && 'Automatic shutdown',
    ammoTN > 0 && `Ammo explosion risk (TN ${ammoTN})`,
    pilotDamage > 0 &&
      `Pilot heat damage (${pilotDamage} ${pilotDamage === 1 ? 'pt' : 'pts'})`,
    lostMP > 0 && `-${lostMP} walking MP`,
    toHit > 0 && `+${toHit} to-hit penalty`,
    !automatic && heat >= HEAT_THRESHOLDS.SHUTDOWN_CHECK && 'Shutdown check',
  ].filter((effect): effect is string => typeof effect === 'string');
}
