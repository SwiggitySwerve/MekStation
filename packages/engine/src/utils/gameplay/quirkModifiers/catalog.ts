/**
 * Quirk catalog and ID constants.
 */

import { itemAt } from '@/utils/indexed';

import type { IQuirkCatalogEntry } from './types';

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

  VARIABLE_RANGE_TARGETING: 'variable_range_targeting',

  // Defensive quirks
  DISTRACTING: 'distracting',
  LOW_PROFILE: 'low_profile',
  PROTOTYPE: 'prototype',
  WEAK_LEGS: 'weak_legs',
  COWL: 'cowl',

  // Piloting quirks
  EASY_TO_PILOT: 'easy_to_pilot',
  STABLE: 'stable',
  HARD_TO_PILOT: 'hard_to_pilot',
  UNBALANCED: 'unbalanced',
  CRAMPED_COCKPIT: 'cramped_cockpit',
  ATMOSPHERIC_FLYER: 'atmo_flyer',
  ATMOSPHERIC_INSTABILITY: 'atmo_instability',
  NO_EJECTION: 'no_eject',
  DIFFICULT_EJECT: 'difficult_eject',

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

  // Vehicle quirks
  FRAGILE_FUEL: 'fragile_fuel',
  GAS_HOG: 'gas_hog',
  POWER_REVERSE: 'power_reverse',

  // Heat fault
  FLAWED_COOLING: 'flawed_cooling',
} as const;

/** Weapon quirk identifiers */
export const WEAPON_QUIRK_IDS = {
  ACCURATE: 'accurate',
  INACCURATE: 'inaccurate',
  STABLE_WEAPON: 'stable_weapon',
  IMPROVED_COOLING: 'improved_cooling',
  POOR_COOLING: 'poor_cooling',
  NO_COOLING: 'no_cooling',
  MISREPAIRED: 'misrepaired_weapon',
  MISREPLACED: 'misreplaced_weapon',
  AMMO_FEED_PROBLEMS: 'ammo_feed_problems',
} as const;

// =============================================================================
// Quirk Catalog
// =============================================================================

const NO_BATTLE_EFFECT = 'No effect in battle';

/** Quirks a unit may carry that nothing in a battle reads yet, or ever. */
const WITHOUT_EFFECT: readonly (readonly [
  id: string,
  name: string,
  isPositive: boolean,
  category?: IQuirkCatalogEntry['category'],
])[] = [
  ['compact_mech', "Compact 'Mech", true],
  ['docking_arms', 'Docking Arms', true],
  ['fast_reload', 'Fast Reload', true],
  ['fine_manipulators', 'Fine Manipulators', true],
  ['imp_com', 'Improved Communications', true],
  ['internal_bomb', 'Internal Bomb Bay', true],
  ['nimble_jumper', 'Nimble Jumper', true],
  ['rumble_seat', 'Rumble Seat', true],
  ['trailer_hitch', 'Trailer Hitch', true],
  ['ubiquitous_is', 'Ubiquitous (Inner Sphere)', true, 'campaign'],
  ['ubiquitous_clan', 'Ubiquitous (Clans)', true, 'campaign'],
  ['vestigial_hands_la', 'Vestigial Hands (LA)', true],
  ['vestigial_hands_ra', 'Vestigial Hands (RA)', true],
  ['vtol_rotor_coaxial', 'Coaxial VTOL Rotor', true],
  ['vtol_rotor_dual', 'Dual VTOL Rotor', true],
  ['bad_rep_is', 'Bad Reputation (Inner Sphere)', false, 'campaign'],
  ['bad_rep_clan', 'Bad Reputation (Clans)', false, 'campaign'],
  ['em_inter_whole', 'EM Interference (Whole Unit)', false],
  ['illegal_design', 'Illegal Design', false],
  ['large_dropper', 'Large Dropper', false],
  ['non_standard', 'Non-Standard Parts', false, 'campaign'],
  ['poor_sealing', 'Poor Sealing', false],
  ['poor_work', 'Poor Workmanship', false],
  ['ramshackle', 'Ramshackle', false],
  ['susceptible_cws', 'Susceptible to Centurion Weapon System', false],
  ['unstreamlined', 'Unstreamlined', false],
  ['weak_head_1', 'Weak Head Armor (1)', false],
  ['weak_head_2', 'Weak Head Armor (2)', false],
  ['weak_head_3', 'Weak Head Armor (3)', false],
  ['weak_head_4', 'Weak Head Armor (4)', false],
  ['weak_head_5', 'Weak Head Armor (5)', false],
  ['weak_undercarriage', 'Weak Undercarriage', false],
  ['jettison_capable', 'Jettison-Capable Weapon', true, 'weapon'],
  ['mod_weapons', 'Modular Weapon', true, 'weapon'],
  ['em_interference', 'EM Interference', false, 'weapon'],
  ['exposed_linkage', 'Exposed Weapon Linkage', false, 'weapon'],
  ['non_functional', 'Non-Functional Weapon', false, 'weapon'],
];

/**
 * Every unit and weapon quirk of MegaMek 48fcb2f64 (Quirks.java:75-185,
 * WeaponQuirks.java:45-95) and what it does here.
 */
export const QUIRK_CATALOG: Record<string, IQuirkCatalogEntry> = {
  ...Object.fromEntries(
    WITHOUT_EFFECT.map(([id, name, isPositive, category = 'combat']) => [
      id,
      {
        id,
        name,
        category,
        pipelines: [],
        combatEffect: NO_BATTLE_EFFECT,
        isPositive,
      },
    ]),
  ),
  searchlight: {
    id: 'searchlight',
    name: 'Searchlight',
    category: 'combat',
    pipelines: ['to-hit', 'movement'],
    combatEffect:
      "Carries a searchlight for night battles; 'Mechs and vehicles have one anyway",
    isPositive: true,
  },
  hyper_actuator: {
    id: 'hyper_actuator',
    name: 'Hyper-Extending Actuators',
    category: 'combat',
    pipelines: ['to-hit'],
    combatEffect:
      'The arms can be flipped to fire to the rear, even with lower arms and hands',
    isPositive: true,
  },
  static_feed: {
    id: 'static_feed',
    name: 'Static Ammo Feed',
    category: 'weapon',
    pipelines: ['to-hit'],
    combatEffect:
      'Its ammunition feed can only be moved to a bin of the same kind of round',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.POWER_REVERSE]: {
    id: UNIT_QUIRK_IDS.POWER_REVERSE,
    name: 'Power Reverse',
    category: 'combat',
    pipelines: ['movement'],
    combatEffect: 'A tracked or wheeled vehicle may back away at flank speed',
    isPositive: true,
  },
  easy_maintain: {
    id: 'easy_maintain',
    name: 'Easy to Maintain',
    category: 'campaign',
    pipelines: ['campaign'],
    combatEffect: '-1 to campaign maintenance checks',
    isPositive: true,
  },
  imp_sensors: {
    id: 'imp_sensors',
    name: 'Improved Sensors',
    category: 'combat',
    pipelines: ['to-hit'],
    combatEffect:
      'With Active Probes See Through Woods on, works as an active probe that takes 1 off shots through or into woods up to 4 hexes away (5 for Clan units), or adds 2 hexes to a fitted probe',
    isPositive: true,
  },
  difficult_maintain: {
    id: 'difficult_maintain',
    name: 'Difficult to Maintain',
    category: 'campaign',
    pipelines: ['campaign'],
    combatEffect: '+1 to campaign maintenance checks',
    isPositive: false,
  },
  obsolete: {
    id: 'obsolete',
    name: 'Obsolete',
    category: 'campaign',
    pipelines: ['campaign'],
    combatEffect:
      'Campaign maintenance checks are harder and the unit sells for less as the years pass',
    isPositive: false,
  },
  good_rep_1: {
    id: 'good_rep_1',
    name: 'Good Reputation (1)',
    category: 'campaign',
    pipelines: ['campaign'],
    combatEffect: 'Costs 10% more to buy and sells for 10% more in a campaign',
    isPositive: true,
  },
  good_rep_2: {
    id: 'good_rep_2',
    name: 'Good Reputation (2)',
    category: 'campaign',
    pipelines: ['campaign'],
    combatEffect: 'Costs 25% more to buy and sells for 25% more in a campaign',
    isPositive: true,
  },
  ...Object.fromEntries(
    [
      ['directional_torso_mount', '', 'to the front or the rear', 'combat'],
      ['directional_torso_mount_360', ' (360)', 'to any hexside', 'combat'],
      ['direct_torso_mount', '', 'to the front or the rear', 'weapon'],
      ['direct_torso_mount_quad', ' (360)', 'to any hexside', 'weapon'],
    ].map(([id, suffix, reach, category]) => [
      id,
      {
        id,
        name: `Directional Torso Mount${suffix}`,
        category: category as IQuirkCatalogEntry['category'],
        pipelines: ['to-hit' as const],
        combatEffect: `Its weapons can be turned ${reach} before firing`,
        isPositive: true,
      },
    ]),
  ),
  poor_performance: {
    id: 'poor_performance',
    name: 'Poor Performance',
    category: 'piloting',
    pipelines: ['movement'],
    combatEffect:
      'Goes faster than a walk only after spending all its walking MP the turn before',
    isPositive: false,
  },
  oversized: {
    id: 'oversized',
    name: 'Oversized',
    category: 'defensive',
    pipelines: ['to-hit', 'damage'],
    combatEffect: 'Gets no partial cover as a target',
    isPositive: false,
  },
  scout_bike: {
    id: 'scout_bike',
    name: 'Scout Bike',
    category: 'piloting',
    pipelines: ['movement'],
    combatEffect: 'A hover or wheeled combat vehicle may enter light woods',
    isPositive: true,
  },
  animalistic: {
    id: 'animalistic',
    name: 'Animalistic',
    category: 'piloting',
    pipelines: ['movement'],
    combatEffect: 'A two-legged unit can use the Animal Mimicry ability',
    isPositive: true,
  },
  ext_twist: {
    id: 'ext_twist',
    name: 'Extended Torso Twist',
    category: 'combat',
    pipelines: ['to-hit'],
    combatEffect: 'The torso twists two hexsides instead of one',
    isPositive: true,
  },
  no_twist: {
    id: 'no_twist',
    name: 'No Torso Twist',
    category: 'combat',
    pipelines: ['to-hit'],
    combatEffect: 'The torso cannot twist',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.COWL]: {
    id: UNIT_QUIRK_IDS.COWL,
    name: 'Cowl',
    category: 'defensive',
    pipelines: ['damage'],
    combatEffect:
      'Stops the first 3 damage to the head, unless it comes from straight ahead',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.WEAK_LEGS]: {
    id: UNIT_QUIRK_IDS.WEAK_LEGS,
    name: 'Weak Legs',
    category: 'crit',
    pipelines: ['physical', 'crit'],
    combatEffect:
      'An extra critical check when kicked or after its own Death from Above',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.PROTOTYPE]: {
    id: UNIT_QUIRK_IDS.PROTOTYPE,
    name: 'Prototype',
    category: 'crit',
    pipelines: ['crit'],
    combatEffect: '+2 on critical hit rolls against it',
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
  [UNIT_QUIRK_IDS.VARIABLE_RANGE_TARGETING]: {
    id: UNIT_QUIRK_IDS.VARIABLE_RANGE_TARGETING,
    name: 'Variable Range Targeting',
    category: 'targeting',
    pipelines: ['to-hit'],
    combatEffect:
      '-1 to-hit at long range and +1 at short range, or the reverse when ordered',
    isPositive: true,
  },

  // Defensive quirks
  [UNIT_QUIRK_IDS.DISTRACTING]: {
    id: UNIT_QUIRK_IDS.DISTRACTING,
    name: 'Distracting',
    category: 'defensive',
    // Quirks.java:90 defines it; no MegaMek rule reads it (48fcb2f64).
    pipelines: [],
    combatEffect: NO_BATTLE_EFFECT,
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
    combatEffect:
      '-1 to piloting checks for terrain and heavy damage, for a pilot worse than 3',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.STABLE]: {
    id: UNIT_QUIRK_IDS.STABLE,
    name: 'Stable',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '-1 to stay up after a kick, push or trip',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.HARD_TO_PILOT]: {
    id: UNIT_QUIRK_IDS.HARD_TO_PILOT,
    name: 'Hard to Pilot',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '+1 to piloting checks',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.UNBALANCED]: {
    id: UNIT_QUIRK_IDS.UNBALANCED,
    name: 'Unbalanced',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '+1 to piloting checks for terrain',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.ATMOSPHERIC_FLYER]: {
    id: UNIT_QUIRK_IDS.ATMOSPHERIC_FLYER,
    name: 'Atmospheric Flyer',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '-1 to control rolls of an aircraft',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.ATMOSPHERIC_INSTABILITY]: {
    id: UNIT_QUIRK_IDS.ATMOSPHERIC_INSTABILITY,
    name: 'Atmospheric Flight Instability',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '+1 to control rolls of an aircraft',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.DIFFICULT_EJECT]: {
    id: UNIT_QUIRK_IDS.DIFFICULT_EJECT,
    name: 'Difficult Ejection',
    category: 'combat',
    pipelines: ['ejection'],
    combatEffect: 'One more hit to the pilot after a badly failed ejection',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.NO_EJECTION]: {
    id: UNIT_QUIRK_IDS.NO_EJECTION,
    name: 'No Ejection System',
    category: 'combat',
    pipelines: ['ejection'],
    combatEffect: 'The pilot cannot eject',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.CRAMPED_COCKPIT]: {
    id: UNIT_QUIRK_IDS.CRAMPED_COCKPIT,
    name: 'Cramped Cockpit',
    category: 'piloting',
    pipelines: ['psr'],
    combatEffect: '+1 to piloting checks',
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
    combatEffect: 'Cannot punch, push or swing a weapon; +2 to stand up',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.LOW_ARMS]: {
    id: UNIT_QUIRK_IDS.LOW_ARMS,
    name: 'Low Arms',
    category: 'physical',
    pipelines: [],
    combatEffect: NO_BATTLE_EFFECT,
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
    pipelines: ['physical', 'to-hit'],
    combatEffect:
      '+2 to punch or swing a weapon held in an arm; its arm weapons judge terrain from one level higher',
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
    combatEffect: '+1 to-hit for its own attacks',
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
    pipelines: ['to-hit'],
    combatEffect: '+1 to-hit for leg and swarm attacks on this unit',
    isPositive: true,
  },
  [UNIT_QUIRK_IDS.EXPOSED_ACTUATORS]: {
    id: UNIT_QUIRK_IDS.EXPOSED_ACTUATORS,
    name: 'Exposed Actuators',
    category: 'physical',
    pipelines: ['to-hit'],
    combatEffect: '-1 to-hit for leg and swarm attacks on this unit',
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
    combatEffect: '-1 to-hit for this weapon while running',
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
  [WEAPON_QUIRK_IDS.MISREPAIRED]: {
    id: WEAPON_QUIRK_IDS.MISREPAIRED,
    name: 'Misrepaired Weapon',
    category: 'weapon',
    pipelines: ['to-hit'],
    combatEffect: '+1 to-hit for this weapon',
    isPositive: false,
  },
  [WEAPON_QUIRK_IDS.MISREPLACED]: {
    id: WEAPON_QUIRK_IDS.MISREPLACED,
    name: 'Misreplaced Weapon',
    category: 'weapon',
    pipelines: ['to-hit'],
    combatEffect: '+1 to-hit for this weapon',
    isPositive: false,
  },
  [WEAPON_QUIRK_IDS.AMMO_FEED_PROBLEMS]: {
    id: WEAPON_QUIRK_IDS.AMMO_FEED_PROBLEMS,
    name: 'Ammo Feed Problem',
    category: 'weapon',
    pipelines: ['damage'],
    combatEffect:
      'On an attack roll of 2 the weapon may jam or a round may go off in it',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.FLAWED_COOLING]: {
    id: UNIT_QUIRK_IDS.FLAWED_COOLING,
    name: 'Flawed Cooling System',
    category: 'combat',
    pipelines: ['heat'],
    combatEffect:
      'Heavy damage, a fall or a physical attack may break the cooling: 5 more heat a turn',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.FRAGILE_FUEL]: {
    id: UNIT_QUIRK_IDS.FRAGILE_FUEL,
    name: 'Fragile Fuel Tank',
    category: 'combat',
    pipelines: ['damage'],
    combatEffect:
      'A critical hit on a vehicle with a fuel engine may blow its tank',
    isPositive: false,
  },
  [UNIT_QUIRK_IDS.GAS_HOG]: {
    id: UNIT_QUIRK_IDS.GAS_HOG,
    name: 'Gas Hog',
    category: 'combat',
    pipelines: ['movement'],
    combatEffect: 'Burns twice the fuel above safe thrust, where fuel counts',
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
const NATIVE_QUIRK_IDS: Readonly<Record<string, string>> = {
  easy_pilot: UNIT_QUIRK_IDS.EASY_TO_PILOT,
  imp_target_short: UNIT_QUIRK_IDS.IMPROVED_TARGETING_SHORT,
  imp_target_med: UNIT_QUIRK_IDS.IMPROVED_TARGETING_MEDIUM,
  imp_target_long: UNIT_QUIRK_IDS.IMPROVED_TARGETING_LONG,
  poor_target_short: UNIT_QUIRK_IDS.POOR_TARGETING_SHORT,
  poor_target_med: UNIT_QUIRK_IDS.POOR_TARGETING_MEDIUM,
  poor_target_long: UNIT_QUIRK_IDS.POOR_TARGETING_LONG,
  hard_pilot: UNIT_QUIRK_IDS.HARD_TO_PILOT,
  pro_actuator: UNIT_QUIRK_IDS.PROTECTED_ACTUATORS,
  exp_actuator: UNIT_QUIRK_IDS.EXPOSED_ACTUATORS,
  imp_cooling: WEAPON_QUIRK_IDS.IMPROVED_COOLING,
};

/** The quirk by a unit file's id; some name a location, "id:RT". */
export function findQuirk(id: string): IQuirkCatalogEntry | undefined {
  const bare = itemAt(id.split(':'), 0);
  return QUIRK_CATALOG[NATIVE_QUIRK_IDS[bare] ?? bare];
}

/** The id a unit file holds for a quirk of the catalog. */
export function nativeQuirkId(catalogId: string): string {
  const native = Object.entries(NATIVE_QUIRK_IDS).find(
    ([, id]) => id === catalogId,
  );
  return native?.[0] ?? catalogId;
}

/** Check membership without counting native/legacy spellings twice. */
export function hasQuirk(
  unitQuirks: readonly string[],
  quirkId: string,
): boolean {
  const canonicalId = NATIVE_QUIRK_IDS[quirkId] ?? quirkId;
  return unitQuirks.some((id) => (NATIVE_QUIRK_IDS[id] ?? id) === canonicalId);
}
