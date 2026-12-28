import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { defaults } from './campaignOptionMeta';

export const GENERAL_EVENT_OPTIONS: Record<string, ICampaignOptionMeta> = {
  dateFormat: {
    key: 'dateFormat',
    label: 'Date Format',
    description: 'Date format for display',
    type: 'string',
    defaultValue: defaults.dateFormat,
  },
  useFactionRules: {
    key: 'useFactionRules',
    label: 'Use Faction Rules',
    description: 'Whether to use faction-specific rules',
    type: 'boolean',
    defaultValue: defaults.useFactionRules,
  },
  techLevel: {
    key: 'techLevel',
    label: 'Highest Technology Level',
    description: 'Parts above this level cannot be ordered.',
    type: 'number',
    min: 0,
    max: 4,
    step: 1,
    defaultValue: defaults.techLevel,
  },
  partLimitsCount: {
    key: 'partLimitsCount',
    label: 'Part Limits Count',
    description: 'Set by the app; see withPartLimits.',
    type: 'boolean',
    defaultValue: defaults.partLimitsCount,
  },
  useAcquisitionSystem: {
    key: 'useAcquisitionSystem',
    label: 'Search For Ordered Parts',
    description:
      'Finding an ordered part takes a roll. Off means it ships the next day.',
    type: 'boolean',
    defaultValue: defaults.useAcquisitionSystem,
  },
  planetAffectsParts: {
    key: 'planetAffectsParts',
    label: 'Planet Affects Finding Parts',
    description:
      'The technology and output of the planet change the chance of finding a part.',
    type: 'boolean',
    defaultValue: defaults.planetAffectsParts,
  },
  acquisitionTransitUnit: {
    key: 'acquisitionTransitUnit',
    label: 'Delivery Time',
    description: 'What delivery times are counted in.',
    type: 'enum',
    enumValues: ['day', 'week', 'month'],
    defaultValue: defaults.acquisitionTransitUnit,
  },
  clanPartsPenalty: {
    key: 'clanPartsPenalty',
    label: 'Clan Parts Penalty',
    description:
      'Clan parts are harder to find on a planet that no Clan holds.',
    type: 'boolean',
    defaultValue: defaults.clanPartsPenalty,
  },
  restockParts: {
    key: 'restockParts',
    label: 'Restock Stores',
    description:
      'Every Monday, order the parts repairs need and top up spares to the stock levels.',
    type: 'boolean',
    defaultValue: defaults.restockParts,
  },
  // Not on the Options page: only older saves are read by it.
  restockLevelPercent: {
    key: 'restockLevelPercent',
    label: 'Restock Level (%)',
    description:
      'Spare armor and ammunition to keep, as a share of what the units carry.',
    type: 'number',
    min: 0,
    max: 1000,
    step: 5,
    defaultValue: defaults.restockLevelPercent,
  },
  limitByYear: {
    key: 'limitByYear',
    label: 'Limit Parts By Year',
    description: 'Parts nobody makes yet cannot be ordered.',
    type: 'boolean',
    defaultValue: defaults.limitByYear,
  },
  allowClanEquipment: {
    key: 'allowClanEquipment',
    label: 'Allow Clan Equipment',
    description: 'Clan parts can be ordered.',
    type: 'boolean',
    defaultValue: defaults.allowClanEquipment,
  },
  useRandomEvents: {
    key: 'useRandomEvents',
    label: 'Calendar Events',
    description: 'The day report tells of holidays and moments in history.',
    type: 'boolean',
    defaultValue: defaults.useRandomEvents,
  },
  usePrisonerEvents: {
    key: 'usePrisonerEvents',
    label: 'Prisoners Of War',
    description:
      'Winning a contract battle can take enemy pilots prisoner, with ransom offers and prisoner events.',
    type: 'boolean',
    defaultValue: defaults.usePrisonerEvents,
  },
  useLifeEvents: {
    key: 'useLifeEvents',
    label: 'Holidays',
    description: "New Year's Day, Commander's Day and the like are celebrated.",
    type: 'boolean',
    defaultValue: defaults.useLifeEvents,
  },
  useContractEvents: {
    key: 'useContractEvents',
    label: 'Monthly Contract Events',
    description:
      'Each month a contract can bring an extra battle, a change in enemy morale, or a bonus or cut in pay.',
    type: 'boolean',
    defaultValue: defaults.useContractEvents,
  },
  simulateGrayMonday: {
    key: 'simulateGrayMonday',
    label: 'Gray Monday',
    description:
      'In August 3132 the banks fail, and the company loses 99% of its money.',
    type: 'boolean',
    defaultValue: defaults.simulateGrayMonday,
  },
  enableDayReportNotifications: {
    key: 'enableDayReportNotifications',
    label: 'Day Report',
    description: 'Show a report after each day.',
    type: 'boolean',
    defaultValue: defaults.enableDayReportNotifications,
  },
};
