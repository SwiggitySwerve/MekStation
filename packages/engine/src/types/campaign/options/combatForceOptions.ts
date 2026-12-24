import { CORE_BATTLE_RULES } from '@/constants/scenario/battleSetupRules';
import { CAPPED_AMMO_EXPLOSIONS } from '@/utils/gameplay/ammoTracking/cappedExplosions';
import {
  CORE_IMMOBILE_CHARGE,
  CORE_LEG_DAMAGE,
  CORE_SEATBELT,
  CORE_WATER,
} from '@/utils/gameplay/coreRules';
import { WALK_BACKWARDS_LEVELS } from '@/utils/gameplay/movement/backwardMove';

import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { defaults, OptionGroupId } from './campaignOptionMeta';

/** The campaign switch for a Core rule, worded as the battle setup words it. */
function coreRuleOption(
  key:
    | 'cappedAmmoExplosions'
    | 'coreLegDamage'
    | 'coreImmobileCharge'
    | 'coreSeatbelt'
    | 'coreWater'
    | 'walkBackwardsLevels',
  id: (typeof CORE_BATTLE_RULES)[number]['id'],
): ICampaignOptionMeta {
  const rules: readonly { id: string; label: string; description: string }[] =
    CORE_BATTLE_RULES;
  const rule = rules.find((candidate) => candidate.id === id);
  return {
    key,
    group: OptionGroupId.Combat,
    label: rule?.label ?? key,
    description: rule?.description ?? '',
    type: 'boolean',
    defaultValue: defaults[key] ?? false,
  };
}

export const COMBAT_FORCE_OPTIONS: Record<string, ICampaignOptionMeta> = {
  useAutoResolve: {
    key: 'useAutoResolve',
    group: OptionGroupId.Combat,
    label: 'Use Auto-Resolve',
    description: 'Whether to use auto-resolve for battles',
    type: 'boolean',
    defaultValue: defaults.useAutoResolve,
  },
  autoResolveCasualtyRate: {
    key: 'autoResolveCasualtyRate',
    group: OptionGroupId.Combat,
    label: 'Auto-Resolve Casualty Rate',
    description: 'Casualty rate multiplier for auto-resolve (1.0 = normal)',
    type: 'number',
    min: 0,
    max: 10,
    step: 0.1,
    defaultValue: defaults.autoResolveCasualtyRate,
  },
  allowPilotCapture: {
    key: 'allowPilotCapture',
    group: OptionGroupId.Combat,
    label: 'Enemy Captures Your Pilots',
    description:
      'After a lost contract battle the enemy may take pilots who were left on the field. You can buy them back.',
    type: 'boolean',
    defaultValue: defaults.allowPilotCapture,
  },
  useRandomInjuries: {
    key: 'useRandomInjuries',
    group: OptionGroupId.Combat,
    label: 'Use Random Injuries',
    description: 'Whether to use random pilot injuries',
    type: 'boolean',
    defaultValue: defaults.useRandomInjuries,
  },
  pilotDeathChance: {
    key: 'pilotDeathChance',
    group: OptionGroupId.Combat,
    label: 'Pilot Death Chance',
    description: 'Chance of pilot death on mech destruction (0.0-1.0)',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.01,
    defaultValue: defaults.pilotDeathChance,
  },
  autoEject: {
    key: 'autoEject',
    group: OptionGroupId.Combat,
    label: 'Auto Eject',
    description: 'Whether ejection is automatic on destruction',
    type: 'boolean',
    defaultValue: defaults.autoEject,
  },
  trackAmmunition: {
    key: 'trackAmmunition',
    group: OptionGroupId.Combat,
    label: 'Track Ammunition',
    description: 'Whether to track ammunition usage',
    type: 'boolean',
    defaultValue: defaults.trackAmmunition,
  },
  playWithoutQuirks: {
    key: 'playWithoutQuirks',
    group: OptionGroupId.Combat,
    label: 'Play Without Quirks',
    description:
      "Turns off unit quirks in this campaign's battles, maintenance checks and sale prices.",
    type: 'boolean',
    defaultValue: defaults.playWithoutQuirks ?? false,
  },
  cappedAmmoExplosions: coreRuleOption(
    'cappedAmmoExplosions',
    CAPPED_AMMO_EXPLOSIONS,
  ),
  coreLegDamage: coreRuleOption('coreLegDamage', CORE_LEG_DAMAGE),
  coreImmobileCharge: coreRuleOption(
    'coreImmobileCharge',
    CORE_IMMOBILE_CHARGE,
  ),
  coreSeatbelt: coreRuleOption('coreSeatbelt', CORE_SEATBELT),
  coreWater: coreRuleOption('coreWater', CORE_WATER),
  walkBackwardsLevels: coreRuleOption(
    'walkBackwardsLevels',
    WALK_BACKWARDS_LEVELS,
  ),
  useAtBScenarios: {
    key: 'useAtBScenarios',
    group: OptionGroupId.Combat,
    label: 'Weekly Contract Battles',
    description:
      'Every Monday the enemy may meet each of your forces. A battle you decline or let pass counts as lost, and a contract ended without any battle pays less.',
    type: 'boolean',
    defaultValue: false,
  },
  difficultyMultiplier: {
    key: 'difficultyMultiplier',
    group: OptionGroupId.Combat,
    label: 'Enemy Strength',
    description:
      'How strong the enemy is next to the units you send, from 0.5 (half) to 2 (double). It varies by 15 to 20 percent from battle to battle.',
    type: 'number',
    min: 0.5,
    max: 2.0,
    step: 0.1,
    defaultValue: 1.0,
  },
  maxUnitsPerLance: {
    key: 'maxUnitsPerLance',
    group: OptionGroupId.ForceOrganization,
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
    group: OptionGroupId.ForceOrganization,
    label: 'Max Lances Per Company',
    description: 'Maximum lances per company',
    type: 'number',
    min: 1,
    max: 12,
    step: 1,
    defaultValue: defaults.maxLancesPerCompany,
  },
  enforceFormationRules: {
    key: 'enforceFormationRules',
    group: OptionGroupId.ForceOrganization,
    label: 'Enforce Formation Rules',
    description:
      'A lance refuses a unit that would break the two rules above. Off, the Forces page only warns. Lances that already break them stay as they are.',
    type: 'boolean',
    defaultValue: defaults.enforceFormationRules,
  },
  allowMixedFormations: {
    key: 'allowMixedFormations',
    group: OptionGroupId.ForceOrganization,
    label: 'Allow Mixed Formations',
    description:
      'A lance may hold both Inner Sphere and Clan technology. Off, a lance that mixes them is warned about.',
    type: 'boolean',
    defaultValue: defaults.allowMixedFormations,
  },
  requireForceCommanders: {
    key: 'requireForceCommanders',
    group: OptionGroupId.ForceOrganization,
    label: 'Require Force Commanders',
    description: 'Whether to require commanders for forces',
    type: 'boolean',
    defaultValue: defaults.requireForceCommanders,
  },
  useCombatTeams: {
    key: 'useCombatTeams',
    group: OptionGroupId.ForceOrganization,
    label: 'Use Combat Teams',
    description: 'Whether to use combat teams (AtB)',
    type: 'boolean',
    defaultValue: defaults.useCombatTeams,
  },
};
