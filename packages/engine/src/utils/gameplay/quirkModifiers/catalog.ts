/**
 * Quirk catalog and ID constants.
 */

import { IQuirkCatalogEntry } from './types';

// =============================================================================
// Quirk ID Constants
// =============================================================================

/** Unit quirk identifiers — match the string values used in MTF/BLK quirk lines */
export const UNIT_QUIRK_IDS = {
  // Targeting quirks
  ANTI_AIR: 'anti_air',
  IMPROVED_TARGETING_SHORT: 'improved_targeting_short',
  IMPROVED_TARGETING_MEDIUM: 'improved_targeting_medium',
  IMPROVED_TARGETING_LONG: 'improved_targeting_long',
  POOR_TARGETING_SHORT: 'poor_targeting_short',
  POOR_TARGETING_MEDIUM: 'poor_targeting_medium',
  POOR_TARGETING_LONG: 'poor_targeting_long',

  // Defensive quirks
  DISTRACTING: 'distracting',
  LOW_PROFILE: 'low_profile',
  PROTOTYPE: 'prototype',
  WEAK_LEGS: 'weak_legs',

  // Piloting quirks
  EASY_TO_PILOT: 'easy_to_pilot',
  STABLE: 'stable',
  HARD_TO_PILOT: 'hard_to_pilot',
  UNBALANCED: 'unbalanced',
  CRAMPED_COCKPIT: 'cramped_cockpit',

  // Physical quirks
  BATTLE_FISTS_LA: 'battle_fists_la',
  BATTLE_FISTS_RA: 'battle_fists_ra',
  NO_ARMS: 'no_arms',
  LOW_ARMS: 'low_arms',

  BARREL_FISTS_LA: 'barrel_fists_la',
  BARREL_FISTS_RA: 'barrel_fists_ra',
  OVERHEAD_ARMS: 'overhead_arms',
  REINFORCED_LEGS: 'reinforced_legs',

  // Heat quirks
  COMBAT_COMPUTER: 'combat_computer',
  IMPROVED_LIFE_SUPPORT: 'imp_life_support',
  POOR_LIFE_SUPPORT: 'poor_life_support',

  // Initiative quirks
  COMMAND_MECH: 'command_mech',
  BATTLE_COMPUTER: 'battle_computer',

  // Combat quirks
  SENSOR_GHOSTS: 'sensor_ghosts',
  MULTI_TRAC: 'multi_trac',

  // Campaign maintenance quirks
  RUGGED_1: 'rugged_1',
  RUGGED_2: 'rugged_2',

  // Anti-Mek physical attack quirks
  PROTECTED_ACTUATORS: 'protected_actuators',
  EXPOSED_ACTUATORS: 'exposed_actuators',
} as const;

/** Weapon quirk identifiers */
export const WEAPON_QUIRK_IDS = {
  ACCURATE: 'accurate',
  INACCURATE: 'inaccurate',
  STABLE_WEAPON: 'stable_weapon',
  IMPROVED_COOLING: 'improved_cooling',
  POOR_COOLING: 'poor_cooling',
  NO_COOLING: 'no_cooling',
} as const;

// =============================================================================
// Quirk Catalog
// =============================================================================

/**
 * Complete quirk catalog — all unit and weapon quirks with combat effects.
 */
export const QUIRK_CATALOG: Record<string, IQuirkCatalogEntry> = {
  [UNIT_QUIRK_IDS.WEAK_LEGS]: {
    id: UNIT_QUIRK_IDS.WEAK_LEGS,
    name: 'Weak Legs',
    category: 'crit',
    pipelines: ['physical', 'crit'],
    combatEffect: 'Extra normal critical checks after a kick or successful DFA',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.PROTOTYPE]: {
    id: UNIT_QUIRK_IDS.PROTOTYPE,
    name: 'Prototype',
    category: 'crit',
    pipelines: ['crit'],
    combatEffect:
      '+2 BattleMech ranged critical determination; other paths remain open',
    isPositive: false,
  },
  // Targeting quirks
  [UNIT_QUIRK_IDS.ANTI_AIR]: {
    id: UNIT_QUIRK_IDS.ANTI_AIR,
    name: 'Anti-Air Targeting',
    category: 'targeting',
    pipelines: ['to-hit'],
    combatEffect: '-2 to-hit against an airborne target',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.IMPROVED_TARGETING_SHORT]: {
    id: UNIT_QUIRK_IDS.IMPROVED_TARGETING_SHORT,
    name: 'Improved Targeting (Short)',
    category: 'targeting',
    pipelines: ['to-hit'],
    combatEffect: '-1 to-hit at short range',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.IMPROVED_TARGETING_MEDIUM]: {
    id: UNIT_QUIRK_IDS.IMPROVED_TARGETING_MEDIUM,
    name: 'Improved Targeting (Medium)',
    category: 'targeting',
    pipelines: ['to-hit'],
    combatEffect: '-1 to-hit at medium range',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.IMPROVED_TARGETING_LONG]: {
    id: UNIT_QUIRK_IDS.IMPROVED_TARGETING_LONG,
    name: 'Improved Targeting (Long)',
    category: 'targeting',
    pipelines: ['to-hit'],
    combatEffect: '-1 to-hit at long range',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.POOR_TARGETING_SHORT]: {
    id: UNIT_QUIRK_IDS.POOR_TARGETING_SHORT,
    name: 'Poor Targeting (Short)',
    category: 'targeting',
    pipelines: ['to-hit'],
    combatEffect: '+1 to-hit at short range',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.POOR_TARGETING_MEDIUM]: {
    id: UNIT_QUIRK_IDS.POOR_TARGETING_MEDIUM,
    name: 'Poor Targeting (Medium)',
    category: 'targeting',
    pipelines: ['to-hit'],
    combatEffect: '+1 to-hit at medium range',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.POOR_TARGETING_LONG]: {
    id: UNIT_QUIRK_IDS.POOR_TARGETING_LONG,
    name: 'Poor Targeting (Long)',
    category: 'targeting',
    pipelines: ['to-hit'],
    combatEffect: '+1 to-hit at long range',
    isPositive: false,
  },

  // Defensive quirks
  [UNIT_QUIRK_IDS.DISTRACTING]: {
    id: UNIT_QUIRK_IDS.DISTRACTING,
    name: 'Distracting',
    category: 'defensive',
    // Quirks.java:90 defines it; no MegaMek rule reads it (48fcb2f64).
    pipelines: [],
    combatEffect: 'No effect in battle',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.LOW_PROFILE]: {
    id: UNIT_QUIRK_IDS.LOW_PROFILE,
    name: 'Low Profile',
    category: 'defensive',
    pipelines: ['damage', 'crit'],
    combatEffect:
      'A hit on the target number or one above glances: half damage, -2 critical roll, -4 cluster roll',
    isPositive: true,
  },

  // Piloting quirks
  [UNIT_QUIRK_IDS.EASY_TO_PILOT]: {
    id: UNIT_QUIRK_IDS.EASY_TO_PILOT,
    name: 'Easy to Pilot',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '-1 PSR for terrain',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.STABLE]: {
    id: UNIT_QUIRK_IDS.STABLE,
    name: 'Stable',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '-1 to all PSRs',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.HARD_TO_PILOT]: {
    id: UNIT_QUIRK_IDS.HARD_TO_PILOT,
    name: 'Hard to Pilot',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '+1 to PSRs unless native DNI is active',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.UNBALANCED]: {
    id: UNIT_QUIRK_IDS.UNBALANCED,
    name: 'Unbalanced',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '+1 PSR for terrain',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.CRAMPED_COCKPIT]: {
    id: UNIT_QUIRK_IDS.CRAMPED_COCKPIT,
    name: 'Cramped Cockpit',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '+1 to all piloting rolls',
    isPositive: false,
  },

  // Physical quirks
  [UNIT_QUIRK_IDS.BATTLE_FISTS_LA]: {
    id: UNIT_QUIRK_IDS.BATTLE_FISTS_LA,
    name: 'Battle Fists (LA)',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: '-1 left arm punch to-hit',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.BATTLE_FISTS_RA]: {
    id: UNIT_QUIRK_IDS.BATTLE_FISTS_RA,
    name: 'Battle Fists (RA)',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: '-1 right arm punch to-hit',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.NO_ARMS]: {
    id: UNIT_QUIRK_IDS.NO_ARMS,
    name: 'No Arms',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: 'Cannot perform punch attacks',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.LOW_ARMS]: {
    id: UNIT_QUIRK_IDS.LOW_ARMS,
    name: 'Low Arms',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: 'Registered quirk; no source-backed combat resolver',
    isPositive: false,
  },

  [UNIT_QUIRK_IDS.BARREL_FISTS_LA]: {
    id: UNIT_QUIRK_IDS.BARREL_FISTS_LA,
    name: 'Barrel Fists (LA)',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: 'No +1 to punch with a left arm that has no working hand',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.BARREL_FISTS_RA]: {
    id: UNIT_QUIRK_IDS.BARREL_FISTS_RA,
    name: 'Barrel Fists (RA)',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: 'No +1 to punch with a right arm that has no working hand',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.OVERHEAD_ARMS]: {
    id: UNIT_QUIRK_IDS.OVERHEAD_ARMS,
    name: 'Overhead Arms',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: '+2 to punch or swing a weapon held in an arm',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.REINFORCED_LEGS]: {
    id: UNIT_QUIRK_IDS.REINFORCED_LEGS,
    name: 'Reinforced Legs',
    category: 'physical',
    pipelines: ['physical', 'damage'],
    combatEffect: 'Takes half the damage of its own Death from Above',
    isPositive: true,
  },

  // Heat quirks
  [UNIT_QUIRK_IDS.COMBAT_COMPUTER]: {
    id: UNIT_QUIRK_IDS.COMBAT_COMPUTER,
    name: 'Combat Computer',
    category: 'heat',
    pipelines: ['heat'],
    combatEffect: 'Up to 4 less heat each turn',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.IMPROVED_LIFE_SUPPORT]: {
    id: UNIT_QUIRK_IDS.IMPROVED_LIFE_SUPPORT,
    name: 'Improved Life Support',
    category: 'heat',
    pipelines: ['heat'],
    combatEffect:
      'With damaged life support, heat hurts the pilot as if it were 5 lower',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.POOR_LIFE_SUPPORT]: {
    id: UNIT_QUIRK_IDS.POOR_LIFE_SUPPORT,
    name: 'Poor Life Support',
    category: 'heat',
    pipelines: ['heat'],
    combatEffect:
      'With damaged life support, heat hurts the pilot as if it were 5 higher',
    isPositive: false,
  },

  // Initiative quirks
  [UNIT_QUIRK_IDS.COMMAND_MECH]: {
    id: UNIT_QUIRK_IDS.COMMAND_MECH,
    name: 'Command Mech',
    category: 'initiative',
    pipelines: ['initiative'],
    combatEffect: '+1 initiative',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.BATTLE_COMPUTER]: {
    id: UNIT_QUIRK_IDS.BATTLE_COMPUTER,
    name: 'Battle Computer',
    category: 'initiative',
    pipelines: ['initiative'],
    combatEffect: '+2 initiative (not cumulative with Command Mech)',
    isPositive: true,
  },

  // Combat quirks
  [UNIT_QUIRK_IDS.SENSOR_GHOSTS]: {
    id: UNIT_QUIRK_IDS.SENSOR_GHOSTS,
    name: 'Sensor Ghosts',
    category: 'combat',
    pipelines: ['to-hit'],
    combatEffect: '+1 to own attacks (self-penalty)',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.MULTI_TRAC]: {
    id: UNIT_QUIRK_IDS.MULTI_TRAC,
    name: 'Multi-Trac',
    category: 'combat',
    pipelines: ['to-hit'],
    combatEffect: 'No secondary target penalty outside the rear arc',
    isPositive: true,
  },

  // Campaign maintenance quirks
  [UNIT_QUIRK_IDS.RUGGED_1]: {
    id: UNIT_QUIRK_IDS.RUGGED_1,
    name: 'Rugged (1)',
    category: 'campaign',
    pipelines: ['campaign'],
    combatEffect: 'Maintenance cycle duration is doubled',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.RUGGED_2]: {
    id: UNIT_QUIRK_IDS.RUGGED_2,
    name: 'Rugged (2)',
    category: 'campaign',
    pipelines: ['campaign'],
    combatEffect: 'Maintenance cycle duration is tripled',
    isPositive: true,
  },

  // Anti-Mek physical attack quirks
  [UNIT_QUIRK_IDS.PROTECTED_ACTUATORS]: {
    id: UNIT_QUIRK_IDS.PROTECTED_ACTUATORS,
    name: 'Protected Actuators',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: '+1 enemy anti-Mek Leg/Swarm attack target number',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.EXPOSED_ACTUATORS]: {
    id: UNIT_QUIRK_IDS.EXPOSED_ACTUATORS,
    name: 'Exposed Actuators',
    category: 'physical',
    pipelines: ['physical'],
    combatEffect: '-1 enemy anti-Mek Leg/Swarm attack target number',
    isPositive: false,
  },

  // Weapon quirks
  [WEAPON_QUIRK_IDS.ACCURATE]: {
    id: WEAPON_QUIRK_IDS.ACCURATE,
    name: 'Accurate',
    category: 'weapon',
    pipelines: ['to-hit'],
    combatEffect: '-1 to-hit for this weapon',
    isPositive: true,
  },
  [WEAPON_QUIRK_IDS.INACCURATE]: {
    id: WEAPON_QUIRK_IDS.INACCURATE,
    name: 'Inaccurate',
    category: 'weapon',
    pipelines: ['to-hit'],
    combatEffect: '+1 to-hit for this weapon',
    isPositive: false,
  },
  [WEAPON_QUIRK_IDS.STABLE_WEAPON]: {
    id: WEAPON_QUIRK_IDS.STABLE_WEAPON,
    name: 'Stable Weapon',
    category: 'weapon',
    pipelines: ['to-hit'],
    combatEffect: '-1 running penalty for this weapon',
    isPositive: true,
  },
  [WEAPON_QUIRK_IDS.IMPROVED_COOLING]: {
    id: WEAPON_QUIRK_IDS.IMPROVED_COOLING,
    name: 'Improved Cooling',
    category: 'weapon',
    pipelines: ['heat'],
    combatEffect: '-1 heat for this weapon',
    isPositive: true,
  },
  [WEAPON_QUIRK_IDS.POOR_COOLING]: {
    id: WEAPON_QUIRK_IDS.POOR_COOLING,
    name: 'Poor Cooling',
    category: 'weapon',
    pipelines: ['heat'],
    combatEffect: '+1 heat for this weapon',
    isPositive: false,
  },
  [WEAPON_QUIRK_IDS.NO_COOLING]: {
    id: WEAPON_QUIRK_IDS.NO_COOLING,
    name: 'No Cooling',
    category: 'weapon',
    pipelines: ['heat'],
    combatEffect: '+2 heat for this weapon',
    isPositive: false,
  },
};

/**
 * Get the number of quirks in the catalog.
 */
export function getQuirkCatalogSize(): number {
  return Object.keys(QUIRK_CATALOG).length;
}

/**
 * Get all quirks that affect a specific pipeline.
 */
export function getQuirksForPipeline(
  pipeline: import('./types').QuirkPipeline,
): IQuirkCatalogEntry[] {
  return Object.values(QUIRK_CATALOG).filter((q) =>
    q.pipelines.includes(pipeline),
  );
}

/**
 * Get all quirks in a specific category.
 */
export function getQuirksByCategory(
  category: import('./types').QuirkCategory,
): IQuirkCatalogEntry[] {
  return Object.values(QUIRK_CATALOG).filter((q) => q.category === category);
}

// Native ids: MegaMek 48fcb2f64 OptionsConstants.java:62,72-74,123,135-137.
// Legacy saved ids remain the public catalog keys; normalize only at lookup.
const NATIVE_UNIT_QUIRK_IDS: Readonly<Record<string, string>> = {
  easy_pilot: UNIT_QUIRK_IDS.EASY_TO_PILOT,
  imp_target_short: UNIT_QUIRK_IDS.IMPROVED_TARGETING_SHORT,
  imp_target_med: UNIT_QUIRK_IDS.IMPROVED_TARGETING_MEDIUM,
  imp_target_long: UNIT_QUIRK_IDS.IMPROVED_TARGETING_LONG,
  poor_target_short: UNIT_QUIRK_IDS.POOR_TARGETING_SHORT,
  poor_target_med: UNIT_QUIRK_IDS.POOR_TARGETING_MEDIUM,
  poor_target_long: UNIT_QUIRK_IDS.POOR_TARGETING_LONG,
  hard_pilot: UNIT_QUIRK_IDS.HARD_TO_PILOT,
};

/** Check membership without counting native/legacy spellings twice. */
export function hasQuirk(
  unitQuirks: readonly string[],
  quirkId: string,
): boolean {
  const canonicalId = NATIVE_UNIT_QUIRK_IDS[quirkId] ?? quirkId;
  return unitQuirks.some(
    (id) => (NATIVE_UNIT_QUIRK_IDS[id] ?? id) === canonicalId,
  );
}
