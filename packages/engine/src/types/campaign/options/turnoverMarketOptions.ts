import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { defaults, OptionGroupId } from './campaignOptionMeta';

export const TURNOVER_MARKET_OPTIONS: Record<string, ICampaignOptionMeta> = {
  useFatigue: {
    key: 'useFatigue',
    group: OptionGroupId.Personnel,
    label: 'Fatigue',
    description:
      'People tire in battle and recover each Monday, faster between contracts. Tired people are more likely to leave.',
    type: 'boolean',
    defaultValue: defaults.useFatigue ?? false,
  },
  fatigueRate: {
    key: 'fatigueRate',
    group: OptionGroupId.Personnel,
    label: 'Fatigue Per Battle',
    description:
      'Points of fatigue for each battle, and again for each new wound. From 5 points someone is tired.',
    type: 'number',
    min: 1,
    max: 10,
    step: 1,
    defaultValue: defaults.fatigueRate ?? 1,
  },
  fatigueLeaveThreshold: {
    key: 'fatigueLeaveThreshold',
    group: OptionGroupId.Personnel,
    label: 'Automatic Leave Threshold',
    description:
      'Someone this tired goes on leave and returns once recovered. 0 turns it off.',
    type: 'number',
    min: 0,
    max: 30,
    step: 1,
    defaultValue: defaults.fatigueLeaveThreshold ?? 0,
  },
  fatigueUndeploymentThreshold: {
    key: 'fatigueUndeploymentThreshold',
    group: OptionGroupId.Personnel,
    label: 'Automatic Stand-Down Threshold',
    description:
      'On Mondays, a force with at least half its units crewed by someone this tired is offered no new battle that week. 0 turns it off.',
    type: 'number',
    min: 0,
    max: 30,
    step: 1,
    defaultValue: defaults.fatigueUndeploymentThreshold ?? 0,
  },
  fieldKitchenCapacity: {
    key: 'fieldKitchenCapacity',
    group: OptionGroupId.Personnel,
    label: 'Field Kitchen Capacity',
    description:
      'People one field kitchen feeds. On contract and planetside, everyone recovers 1 more point a week when the kitchens feed them all.',
    type: 'number',
    min: 1,
    max: 1000,
    step: 1,
    defaultValue: defaults.fieldKitchenCapacity ?? 150,
  },
  fieldKitchenIgnoreNonCombatants: {
    key: 'fieldKitchenIgnoreNonCombatants',
    group: OptionGroupId.Personnel,
    label: 'Kitchens Ignore Non-Combatants',
    description: 'Support staff do not count against field kitchen capacity.',
    type: 'boolean',
    defaultValue: defaults.fieldKitchenIgnoreNonCombatants ?? true,
  },
  useTurnover: {
    key: 'useTurnover',
    group: OptionGroupId.Turnover,
    label: 'Turnover',
    description: 'Personnel can retire or desert.',
    type: 'boolean',
    defaultValue: defaults.useTurnover,
  },
  turnoverFixedTargetNumber: {
    key: 'turnoverFixedTargetNumber',
    group: OptionGroupId.Turnover,
    label: 'Turnover Target Number',
    description:
      'The number a check starts from. Higher means more people leave.',
    type: 'number',
    min: 1,
    max: 12,
    step: 1,
    defaultValue: defaults.turnoverFixedTargetNumber,
  },
  turnoverCheckFrequency: {
    key: 'turnoverCheckFrequency',
    group: OptionGroupId.Turnover,
    label: 'Turnover Checks',
    description: 'How often personnel are checked.',
    type: 'enum',
    enumValues: ['weekly', 'monthly', 'quarterly', 'annually', 'never'],
    defaultValue: defaults.turnoverCheckFrequency,
  },
  turnoverCommanderImmune: {
    key: 'turnoverCommanderImmune',
    group: OptionGroupId.Turnover,
    label: 'Commander Never Leaves',
    description:
      'The commander you name on the Personnel page is never checked for turnover. Without a named commander this changes nothing.',
    type: 'boolean',
    defaultValue: defaults.turnoverCommanderImmune,
  },
  turnoverPayoutMultiplier: {
    key: 'turnoverPayoutMultiplier',
    group: OptionGroupId.Turnover,
    label: 'Retirement Payout',
    description:
      'Monthly salaries paid to someone who leaves at 50 or later, or for a permanent injury.',
    type: 'number',
    min: 0,
    max: 100,
    step: 1,
    defaultValue: defaults.turnoverPayoutMultiplier,
  },
  useHRStrain: {
    key: 'useHRStrain',
    group: OptionGroupId.Turnover,
    label: 'Office Staff Needed',
    description:
      'More people leave when there are too few administrators. A Regular one looks after 30 people.',
    type: 'boolean',
    defaultValue: defaults.useHRStrain,
  },
  useFactionModifiers: {
    key: 'useFactionModifiers',
    group: OptionGroupId.Turnover,
    label: 'Faction Reasons',
    description:
      'Where people come from, a war with their faction, and life in a pirate band change how many leave.',
    type: 'boolean',
    defaultValue: defaults.useFactionModifiers,
  },
  useRecentPromotionModifier: {
    key: 'useRecentPromotionModifier',
    group: OptionGroupId.Turnover,
    label: 'Recent Promotion',
    description:
      'In the six months after a promotion a person is less likely to leave.',
    type: 'boolean',
    defaultValue: defaults.useRecentPromotionModifier,
  },
  trackFactionStanding: {
    key: 'trackFactionStanding',
    group: OptionGroupId.FactionStanding,
    label: 'Faction Standing',
    description:
      'Contract results raise or lower regard with factions, which changes the pay and terms they offer.',
    type: 'boolean',
    defaultValue: defaults.trackFactionStanding,
  },
  regardChangeMultiplier: {
    key: 'regardChangeMultiplier',
    group: OptionGroupId.FactionStanding,
    label: 'Standing Change Rate',
    description: 'How fast regard changes. 1 is normal.',
    type: 'number',
    min: 0,
    max: 10,
    step: 0.1,
    defaultValue: defaults.regardChangeMultiplier,
  },
  standingClosesSystems: {
    key: 'standingClosesSystems',
    group: OptionGroupId.FactionStanding,
    label: 'Standing Closes Systems',
    description:
      'Journeys go around the systems of a faction that outlawed the company or is at war with its own. A contract can still be reached.',
    type: 'boolean',
    defaultValue: defaults.standingClosesSystems,
  },
  standingCommandCircuit: {
    key: 'standingCommandCircuit',
    group: OptionGroupId.FactionStanding,
    label: 'Standing Command Circuits',
    description:
      'An employer that thinks highly of the company lends a command circuit until the contract starts, so JumpShips recharge much faster.',
    type: 'boolean',
    defaultValue: defaults.standingCommandCircuit,
  },
  autoAwardConfig: {
    key: 'autoAwardConfig',
    group: OptionGroupId.Advanced,
    label: 'Auto-Award Configuration',
    description: 'Auto-award system configuration (complex object)',
    type: 'string',
    defaultValue: undefined,
  },
  unitMarketMethod: {
    key: 'unitMarketMethod',
    group: OptionGroupId.Markets,
    label: 'Unit Market',
    description:
      "'Mechs and vehicles are offered for sale on the first of each month.",
    type: 'enum',
    enumValues: ['none', 'atb_monthly'],
    defaultValue: defaults.unitMarketMethod,
  },
  personnelMarketStyle: {
    key: 'personnelMarketStyle',
    group: OptionGroupId.Markets,
    label: 'Hiring Market',
    description: 'Recruits are offered for hire.',
    type: 'enum',
    enumValues: Object.values(PersonnelMarketStyle),
    defaultValue: defaults.personnelMarketStyle,
  },
  contractMarketMethod: {
    key: 'contractMarketMethod',
    group: OptionGroupId.Markets,
    label: 'Contract Market',
    description: 'New contracts are offered each month.',
    type: 'enum',
    enumValues: ['none', 'atb_monthly', 'cam_ops'],
    defaultValue: defaults.contractMarketMethod,
  },
};
