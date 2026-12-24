/**
 * The campaign options a player can change: those the game reads. An option
 * that does nothing yet is left out until the system behind it exists, and one
 * that needs another option is left out while that one is off.
 *
 * `startingFunds` is spent when the campaign is made, so it is not here.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  RANK_SYSTEM_CLAN,
  RANK_SYSTEM_COMSTAR,
  RANK_SYSTEM_GENERIC_HOUSE,
  RANK_SYSTEM_MERCENARY,
  RANK_SYSTEM_SLDF,
} from '@/lib/campaign/ranks/rankSystems';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import type { ICampaignOptionMeta } from './campaignOptionMeta';

import { OPTION_META } from '../CampaignOptionGroup';

export type CampaignOptionValue = boolean | number | string;

export interface IOptionChoice {
  readonly value: string;
  readonly label: string;
}

interface IWorkingOption {
  readonly key: keyof ICampaignOptions;
  /** What to pick from. A saved value not listed acts as the last choice. */
  readonly choices?: readonly IOptionChoice[];
  readonly appliesWhen?: (options: ICampaignOptions) => boolean;
  /** What a campaign from before this option does; else the default. */
  readonly whenAbsent?: CampaignOptionValue;
}

export interface ICampaignOptionField {
  readonly meta: ICampaignOptionMeta;
  readonly choices?: readonly IOptionChoice[];
  readonly value: CampaignOptionValue;
}

const byRole = (o: ICampaignOptions) => o.useRoleBasedSalaries;
const taxed = (o: ICampaignOptions) => byRole(o) && o.useTaxes;
const leaves = (o: ICampaignOptions) => o.useTurnover;
const paysParts = (o: ICampaignOptions) =>
  o.payForRepairs || o.payForAmmunition;
const weeklyBattles = (o: ICampaignOptions) => o.useAtBScenarios === true;
const trains = (o: ICampaignOptions) => o.vocationalXP !== 0;
const hasEvents = (o: ICampaignOptions) => o.useRandomEvents;
const tracksStanding = (o: ICampaignOptions) => o.trackFactionStanding;

const SECTIONS: readonly {
  readonly title: string;
  readonly options: readonly IWorkingOption[];
}[] = [
  {
    title: 'Pay And Upkeep',
    options: [
      { key: 'payForSalaries' },
      { key: 'salaryMultiplier', appliesWhen: (o) => o.payForSalaries },
      { key: 'payForMaintenance' },
      {
        key: 'maintenanceCostMultiplier',
        appliesWhen: (o) => o.payForMaintenance,
      },
      { key: 'checkMaintenance' },
      { key: 'maintenanceCycleDays', appliesWhen: (o) => !!o.checkMaintenance },
      { key: 'useRoleBasedSalaries' },
      {
        key: 'overheadPercent',
        appliesWhen: (o) => byRole(o) && o.payForSalaries,
      },
      { key: 'useFoodAndHousing', appliesWhen: byRole },
      { key: 'useTaxes', appliesWhen: byRole },
      { key: 'taxRate', appliesWhen: taxed },
      {
        key: 'taxFrequency',
        appliesWhen: taxed,
        choices: [
          { value: 'monthly', label: 'Monthly' },
          { value: 'quarterly', label: 'Quarterly' },
          { value: 'annually', label: 'Yearly' },
        ],
      },
      { key: 'useLoanSystem' },
      { key: 'defaultLoanRate', appliesWhen: (o) => o.useLoanSystem },
      { key: 'payForSecondaryRole', appliesWhen: byRole },
      { key: 'useShareSystem', whenAbsent: false },
      {
        key: 'sharesPercent',
        appliesWhen: (o) => o.useShareSystem === true,
      },
    ],
  },
  {
    title: 'Parts And Refits',
    options: [
      { key: 'payForRepairs' },
      { key: 'payForAmmunition' },
      { key: 'acquisitionCostMultiplier', appliesWhen: paysParts },
      { key: 'clanPriceMultiplier' },
      { key: 'mixedTechPriceMultiplier' },
      { key: 'repairCostMultiplier', appliesWhen: (o) => o.payForRepairs },
      { key: 'useAcquisitionSystem' },
      {
        key: 'acquisitionTransitUnit',
        appliesWhen: (o) => o.useAcquisitionSystem === true,
        choices: [
          { value: 'day', label: 'Days' },
          { value: 'week', label: 'Weeks' },
          { value: 'month', label: 'Months' },
        ],
      },
      {
        key: 'planetAffectsParts',
        appliesWhen: (o) => o.useAcquisitionSystem === true,
      },
      {
        key: 'clanPartsPenalty',
        appliesWhen: (o) =>
          o.useAcquisitionSystem === true && o.planetAffectsParts === true,
      },
      { key: 'restockParts' },
      { key: 'restockLevelPercent', appliesWhen: (o) => !!o.restockParts },
    ],
  },
  {
    title: 'Buying And Selling Units',
    options: [
      {
        key: 'unitMarketMethod',
        choices: [
          { value: 'atb_monthly', label: 'On' },
          { value: 'none', label: 'Off' },
        ],
      },
      { key: 'usedEquipmentMultiplier' },
      { key: 'damagedEquipmentMultiplier' },
    ],
  },
  {
    title: 'Experience And Healing',
    options: [
      { key: 'scenarioXP' },
      { key: 'killXPAward' },
      { key: 'killsForXP', appliesWhen: (o) => o.killXPAward !== 0 },
      { key: 'vocationalXP' },
      { key: 'vocationalXPTargetNumber', appliesWhen: trains },
      { key: 'vocationalXPCheckFrequency', appliesWhen: trains },
      { key: 'xpCostMultiplier' },
      { key: 'healingRateMultiplier' },
      { key: 'maxPatientsPerDoctor' },
      { key: 'doctorsUseAdministration' },
      { key: 'tougherHealing' },
      { key: 'permanentInjuries', whenAbsent: false },
      { key: 'taskXP' },
      { key: 'nTasksXP', appliesWhen: (o) => o.taskXP !== 0 },
      { key: 'adminXP' },
      { key: 'adminXPPeriod', appliesWhen: (o) => !!o.adminXP },
      { key: 'missionFailXP' },
      { key: 'missionSuccessXP' },
      { key: 'missionOutstandingXP' },
      { key: 'awardVeterancyAbilities', whenAbsent: false },
      { key: 'useAgingEffects', whenAbsent: false },
    ],
  },
  {
    title: 'Personnel',
    options: [
      {
        key: 'personnelMarketStyle',
        choices: [
          { value: PersonnelMarketStyle.DISABLED, label: 'Off' },
          { value: PersonnelMarketStyle.MEKHQ, label: 'On' },
        ],
      },
      { key: 'useTurnover' },
      {
        key: 'turnoverCheckFrequency',
        appliesWhen: leaves,
        choices: [
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
          { value: 'quarterly', label: 'Quarterly' },
          { value: 'annually', label: 'Yearly' },
          { value: 'never', label: 'Never' },
        ],
      },
      { key: 'turnoverFixedTargetNumber', appliesWhen: leaves },
      { key: 'turnoverPayoutMultiplier', appliesWhen: leaves },
      { key: 'automaticAwards', whenAbsent: false },
      { key: 'useHRStrain', whenAbsent: false, appliesWhen: leaves },
      {
        key: 'rankSystemCode',
        // An unknown code uses the mercenary ranks, so they come last.
        choices: [
          RANK_SYSTEM_GENERIC_HOUSE,
          RANK_SYSTEM_SLDF,
          RANK_SYSTEM_COMSTAR,
          RANK_SYSTEM_CLAN,
          RANK_SYSTEM_MERCENARY,
        ].map(({ code, name }) => ({ value: code, label: name })),
      },
    ],
  },
  {
    title: 'Rules Of Battle',
    options: [{ key: 'playWithoutQuirks' }],
  },
  {
    title: 'Contracts',
    options: [
      { key: 'useAtBScenarios' },
      { key: 'difficultyMultiplier', appliesWhen: weeklyBattles },
      { key: 'useContractEvents', appliesWhen: weeklyBattles },
      { key: 'usePrisonerEvents' },
      { key: 'trackFactionStanding' },
      { key: 'regardChangeMultiplier', appliesWhen: tracksStanding },
      {
        key: 'contractMarketMethod',
        whenAbsent: 'none',
        choices: [
          { value: 'atb_monthly', label: 'On' },
          { value: 'none', label: 'Off' },
        ],
      },
    ],
  },
  {
    title: 'Events',
    options: [
      { key: 'useRandomEvents' },
      { key: 'useLifeEvents', appliesWhen: hasEvents },
      {
        key: 'simulateGrayMonday',
        whenAbsent: false,
        appliesWhen: hasEvents,
      },
    ],
  },
  {
    title: 'Display',
    options: [{ key: 'enableDayReportNotifications' }],
  },
];

function fieldOf(
  options: ICampaignOptions,
  { key, choices, whenAbsent }: IWorkingOption,
): ICampaignOptionField {
  const meta = OPTION_META[key];
  const value = (options[key] ??
    whenAbsent ??
    meta.defaultValue) as CampaignOptionValue;
  if (!choices) return { meta, value };
  return {
    meta,
    choices,
    value: (choices.find((one) => one.value === value) ?? choices.at(-1)!)
      .value,
  };
}

/** The options that change something in this campaign, with their values. */
export function campaignOptionSections(options: ICampaignOptions): readonly {
  readonly title: string;
  readonly fields: readonly ICampaignOptionField[];
}[] {
  return SECTIONS.map(({ title, options: section }) => ({
    title,
    fields: section
      .filter(({ appliesWhen }) => appliesWhen?.(options) ?? true)
      .map((option) => fieldOf(options, option)),
  }));
}

/** Why a value cannot be set, or undefined when it can. */
export function campaignOptionRefusal(
  options: ICampaignOptions,
  key: keyof ICampaignOptions,
  value: CampaignOptionValue,
): string | undefined {
  const field = campaignOptionSections(options)
    .flatMap(({ fields }) => fields)
    .find(({ meta }) => meta.key === key);
  if (!field) return 'This option cannot be changed.';
  const { meta, choices } = field;
  if (choices)
    return choices.some((one) => one.value === value)
      ? undefined
      : `${meta.label} does not have that choice.`;
  if (meta.type === 'boolean')
    return typeof value === 'boolean'
      ? undefined
      : `${meta.label} is either on or off.`;
  const { min = 0, max = Number.MAX_SAFE_INTEGER, step = 1 } = meta;
  if (
    typeof value !== 'number' ||
    !(value >= min && value <= max) ||
    (Number.isInteger(step) && !Number.isInteger(value))
  )
    return `${meta.label} must be a ${Number.isInteger(step) ? 'whole number' : 'number'} from ${min} to ${max}.`;
  return undefined;
}
