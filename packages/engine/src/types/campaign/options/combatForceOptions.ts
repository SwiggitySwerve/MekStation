import {
  ATM_GROUPS,
  BACKWARDS_BETWEEN_LEVELS,
  BLOODHOUND_BEATS_ECM,
  CALLED_SHOTS_OPTION,
  CAPPED_EXPLOSIONS,
  EASIER_ARTILLERY,
  EASIER_STANDING,
  EASIER_WATER,
  ECM_ENDS_ONLY,
  FIGHT_WHILE_CLEARING,
  FUEL_COUNTS,
  GHOST_TARGETS_OPTION,
  HALF_C3_UNDER_ECM,
  HOTTER_FLAMERS,
  IMMOBILE_CHARGES,
  LARGE_IN_MELEE,
  BREACHED_LEG,
  LEGLESS_IMMOBILE,
  LIGHTER_LEG_DAMAGE,
  NARC_HELPS_TO_HIT,
  ONE_ROLL_PER_LEG,
  PROBES_THROUGH_SMOKE,
  PROBES_THROUGH_WOODS,
  PRONE_ONE_ARM,
  SHIELD_BLOWS,
  ONE_CONSCIOUSNESS_ROLL,
  SIMPLER_SEATBELT,
  SPRINTING,
  STARTING_FIRES,
  STRIKE_PRONE,
  TOUGHER_AUTOCANNONS,
  TWO_SALVO_AMS,
} from '@/constants/scenario/battleSetupRules';

import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { defaults } from './campaignOptionMeta';
import { byKey, toggle } from './optionMetaBuilders';

/** The options that switch one battle rule on, each with that rule's texts. */
const RULE_SWITCHES = [
  ['calledShots', CALLED_SHOTS_OPTION],
  ['startingFires', STARTING_FIRES],
  ['fuelConsumption', FUEL_COUNTS],
  ['cappedAmmoExplosions', CAPPED_EXPLOSIONS],
  ['narcImprovesToHit', NARC_HELPS_TO_HIT],
  ['atmGroupsOfSix', ATM_GROUPS],
  ['coreLegDamage', LIGHTER_LEG_DAMAGE],
  ['coreImmobileCharge', IMMOBILE_CHARGES],
  ['coreSeatbelt', SIMPLER_SEATBELT],
  ['coreWater', EASIER_WATER],
  ['coreArtillery', EASIER_ARTILLERY],
  ['coreStandingUp', EASIER_STANDING],
  ['coreLegRolls', ONE_ROLL_PER_LEG],
  ['coreLeglessImmobile', LEGLESS_IMMOBILE],
  ['coreBreachedLeg', BREACHED_LEG],
  ['coreStrikeProne', STRIKE_PRONE],
  ['coreLargeInMelee', LARGE_IN_MELEE],
  ['coreShieldBlows', SHIELD_BLOWS],
  ['coreJamClearing', FIGHT_WHILE_CLEARING],
  ['coreAutocannonHits', TOUGHER_AUTOCANNONS],
  ['coreFlamers', HOTTER_FLAMERS],
  ['coreAntiMissile', TWO_SALVO_AMS],
  ['coreC3UnderEcm', HALF_C3_UNDER_ECM],
  ['coreProbeSmoke', PROBES_THROUGH_SMOKE],
  ['coreProbeEcm', BLOODHOUND_BEATS_ECM],
  ['coreConsciousness', ONE_CONSCIOUSNESS_ROLL],
  ['walkBackwardsLevels', BACKWARDS_BETWEEN_LEVELS],
  ['tacopsSprint', SPRINTING],
  ['proneFireWithOneArm', PRONE_ONE_ARM],
  ['ecmLineEndsOnly', ECM_ENDS_ONLY],
  ['probesSeeThroughWoods', PROBES_THROUGH_WOODS],
  ['ghostTargets', GHOST_TARGETS_OPTION],
] as const;

export const COMBAT_FORCE_OPTIONS: Record<string, ICampaignOptionMeta> = {
  allowPilotCapture: {
    key: 'allowPilotCapture',
    label: 'Enemy Captures Your Pilots',
    description:
      'After a lost contract battle the enemy may take pilots who were left on the field. You can buy them back.',
    type: 'boolean',
    defaultValue: defaults.allowPilotCapture,
  },
  autoEject: {
    key: 'autoEject',
    label: 'Automatic Ejection',
    description:
      "In this campaign's battles the pilot of a 'Mech without CASE is thrown clear when ammunition or equipment explodes inside it.",
    type: 'boolean',
    defaultValue: defaults.autoEject,
  },
  playWithoutQuirks: {
    key: 'playWithoutQuirks',
    // The Options page shows the opposite of the stored value.
    label: 'Use Design Quirks',
    description:
      "Unit quirks count in this campaign's battles, maintenance checks and sale prices.",
    type: 'boolean',
    defaultValue: defaults.playWithoutQuirks ?? false,
  },
  ...byKey(
    RULE_SWITCHES.map(([key, rule]) => ({
      ...toggle(key, rule.label, rule.description),
      defaultValue: defaults[key] ?? false,
    })),
  ),
  reinforcementsArriveLater: {
    key: 'reinforcementsArriveLater',
    label: 'Reinforcements Arrive Later',
    description:
      'Only the company of the force a contract battle belongs to starts on the map. Units from other forces arrive on a later turn, sooner under a commander with Strategy. In co-op the host chooses this for each battle.',
    type: 'boolean',
    defaultValue: defaults.reinforcementsArriveLater ?? false,
  },
  weatherFitsPlanet: {
    key: 'weatherFitsPlanet',
    label: 'Weather Fits the Planet',
    description:
      'Contract battles get no rain, snow or fog in thin air, no snow in heat and no wind in a vacuum.',
    type: 'boolean',
    defaultValue: defaults.weatherFitsPlanet ?? false,
  },
  planetMaps: {
    key: 'planetMaps',
    label: 'Planet Maps',
    description:
      'Contract battles are fought on ground that fits the planet, with its water, woods and hills.',
    type: 'boolean',
    defaultValue: defaults.planetMaps ?? false,
  },
  useAtBScenarios: {
    key: 'useAtBScenarios',
    label: 'Weekly Contract Battles',
    description:
      'Every Monday the enemy may meet each of your forces. A battle you decline or let pass counts as lost, and a contract ended without any battle pays less.',
    type: 'boolean',
    defaultValue: false,
  },
  difficultyMultiplier: {
    key: 'difficultyMultiplier',
    label: 'Enemy Strength',
    description:
      'How strong the enemy is next to your units, from 0.5 (half) to 2 (double). It varies by 15 to 20 percent from battle to battle.',
    type: 'number',
    min: 0.5,
    max: 2.0,
    step: 0.1,
    defaultValue: 1.0,
  },
  enemyMechLances: {
    key: 'enemyMechLances',
    label: "All-'Mech Enemy Lances",
    description:
      "How often an enemy lance is all 'Mechs, next to the two numbers below: 3, 2 and 1 make that three lances in six. A Clan before 3101 goes by its own custom and seldom brings vehicles.",
    type: 'number',
    min: 0,
    max: 10,
    step: 1,
    defaultValue: defaults.enemyMechLances ?? 0,
  },
  enemyMixedLances: {
    key: 'enemyMixedLances',
    label: 'Mixed Enemy Lances',
    description:
      "How often an enemy lance mixes 'Mechs and vehicles. The enemy stays about as strong as without vehicles, so a strong company meets fewer of them than the numbers say. With this and the next number at 0, enemies bring 'Mechs only.",
    type: 'number',
    min: 0,
    max: 10,
    step: 1,
    defaultValue: defaults.enemyMixedLances ?? 0,
  },
  enemyVehicleLances: {
    key: 'enemyVehicleLances',
    label: 'All-Vehicle Enemy Lances',
    description:
      'How often an enemy lance is all vehicles. Pirates and minor powers bring them more often than the numbers say. Vehicles alone cannot match a strong company, so with the other two numbers at 0 the enemy can be weaker.',
    type: 'number',
    min: 0,
    max: 10,
    step: 1,
    defaultValue: defaults.enemyVehicleLances ?? 0,
  },
  enemyAirSupport: {
    key: 'enemyAirSupport',
    label: 'Enemy Air Support (%)',
    description:
      'In how many contract battles of a hundred the enemy brings fighters. They count toward its strength and fly home once half their armor or their ground force is gone. The mission page warns you.',
    type: 'number',
    min: 0,
    max: 100,
    step: 5,
    defaultValue: defaults.enemyAirSupport ?? 0,
  },
  maxUnitsPerLance: {
    key: 'maxUnitsPerLance',
    label: 'Units Per Lance',
    description:
      'A lance with more units than this is warned about. A Clan star holds one more, a ComStar Level II two more.',
    type: 'number',
    min: 1,
    max: 12,
    step: 1,
    defaultValue: defaults.maxUnitsPerLance,
  },
  maxLancesPerCompany: {
    key: 'maxLancesPerCompany',
    label: 'Lances Per Company',
    description: 'A company with more lances than this is warned about.',
    type: 'number',
    min: 1,
    max: 12,
    step: 1,
    defaultValue: defaults.maxLancesPerCompany,
  },
  enforceFormationRules: {
    key: 'enforceFormationRules',
    label: 'Enforce Formation Rules',
    description:
      'A lance refuses a unit that would break the rules above, and a full company another lance. Off, the Forces page only warns. Forces that already break them stay as they are.',
    type: 'boolean',
    defaultValue: defaults.enforceFormationRules,
  },
  allowMixedFormations: {
    key: 'allowMixedFormations',
    label: 'Allow Mixed Formations',
    description:
      'A lance may hold both Inner Sphere and Clan technology. Off, a lance that mixes them is warned about.',
    type: 'boolean',
    defaultValue: defaults.allowMixedFormations,
  },
  requireForceCommanders: {
    key: 'requireForceCommanders',
    label: 'Require Force Commanders',
    description:
      'A force that has units but nobody who can command it is warned about.',
    type: 'boolean',
    defaultValue: defaults.requireForceCommanders,
  },
  useCombatTeams: {
    key: 'useCombatTeams',
    label: 'Use Combat Teams',
    description: 'Whether to use combat teams (AtB)',
    type: 'boolean',
    defaultValue: defaults.useCombatTeams,
  },
};
