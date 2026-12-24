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
import { ALL_RULES_LEVELS, RULES_LEVEL_ORDER } from '@/types/enums/RulesLevel';
import { entryAt } from '@/utils/indexed';

import type { ICampaignOptionMeta } from './campaignOptionMeta';
import type {
  CampaignOptionValue,
  IOptionChoice,
  IWorkingOption,
} from './workingOption';

import { OPTION_META } from '../CampaignOptionGroup';
import { awardSwitches } from './awardSwitches';
import { withPartLimits } from './partLimits';
import { LEGACY_QUALITY_PRICE, type UsedPriceQuality } from './usedPrices';

export type { CampaignOptionValue } from './workingOption';
export type { IOptionChoice } from './workingOption';

export interface ICampaignOptionField {
  /** The option's key, or key and part for one switch of several. */
  readonly id: string;
  readonly meta: ICampaignOptionMeta;
  readonly choices?: readonly IOptionChoice[];
  readonly value: CampaignOptionValue;
}

const byRole = (o: ICampaignOptions) => o.useRoleBasedSalaries;
const taxed = (o: ICampaignOptions) => byRole(o) && o.useTaxes;
const leaves = (o: ICampaignOptions) => o.useTurnover;
const paysParts = (o: ICampaignOptions) =>
  o.payForRepairs || o.payForAmmunition;
const searchesParts = (o: ICampaignOptions) => o.useAcquisitionSystem === true;
const weeklyBattles = (o: ICampaignOptions) => o.useAtBScenarios === true;
const trains = (o: ICampaignOptions) => o.vocationalXP !== 0;
const hasEvents = (o: ICampaignOptions) => o.useRandomEvents;
const tracksStanding = (o: ICampaignOptions) => o.trackFactionStanding;
const hasUnitMarket = (o: ICampaignOptions) =>
  o.unitMarketMethod === 'atb_monthly';
const clanPartsAreHarder = (o: ICampaignOptions) =>
  searchesParts(o) && o.planetAffectsParts === true && !!o.clanPartsPenalty;
/** An older save has one used price, for quality D, and derives the others. */
const legacyUsedPrice =
  (quality: UsedPriceQuality) => (o: Partial<ICampaignOptions>) =>
    o.usedEquipmentMultiplier === undefined
      ? undefined
      : o.usedEquipmentMultiplier * LEGACY_QUALITY_PRICE[quality];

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
      {
        key: 'combatMaintenanceCostMultiplier',
        whenAbsent: 1,
        appliesWhen: (o) => o.payForMaintenance,
      },
      {
        key: 'transitMaintenanceCostMultiplier',
        whenAbsent: 1,
        appliesWhen: (o) => o.payForMaintenance,
      },
      { key: 'maintenanceOnContract' },
      { key: 'maintenanceOffContract' },
      { key: 'maintenanceInTransit' },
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
      {
        key: 'mixedTechPartPriceMultiplier',
        legacy: (o) => o.mixedTechPriceMultiplier,
        about: ['mixed', 'equipment'],
      },
      { key: 'cancelledOrderRefundMultiplier', whenAbsent: 1 },
      {
        key: 'increaseClanRepairCosts',
        whenAbsent: false,
        about: ['clan'],
      },
      { key: 'repairCostMultiplier', appliesWhen: (o) => o.payForRepairs },
      { key: 'useAcquisitionSystem' },
      {
        key: 'acquisitionTransitUnit',
        appliesWhen: searchesParts,
        choices: [
          { value: 'day', label: 'Days' },
          { value: 'week', label: 'Weeks' },
          { value: 'month', label: 'Months' },
        ],
      },
      {
        key: 'planetAffectsParts',
        appliesWhen: searchesParts,
      },
      {
        key: 'clanPartsPenalty',
        appliesWhen: (o) => searchesParts(o) && o.planetAffectsParts === true,
        about: ['clan', 'equipment'],
      },
      {
        key: 'noClanPartsFromInnerSphere',
        whenAbsent: false,
        appliesWhen: clanPartsAreHarder,
        about: ['clan', 'equipment'],
      },
      {
        key: 'clanPartsFromInnerSpherePenalty',
        appliesWhen: (o) =>
          clanPartsAreHarder(o) && o.noClanPartsFromInnerSphere !== true,
        about: ['clan', 'equipment'],
      },
      {
        key: 'clanAcquisitionPenalty',
        appliesWhen: searchesParts,
        about: ['clan', 'equipment'],
      },
      {
        key: 'innerSphereAcquisitionPenalty',
        appliesWhen: searchesParts,
        about: ['innerSphere', 'equipment'],
      },
      { key: 'maxAcquisitions', appliesWhen: searchesParts },
      {
        key: 'techLevel',
        appliesWhen: searchesParts,
        choices: ALL_RULES_LEVELS.map((level) => ({
          value: RULES_LEVEL_ORDER[level],
          label: level,
        })),
      },
      { key: 'limitByYear', appliesWhen: searchesParts },
      {
        key: 'allowClanEquipment',
        appliesWhen: searchesParts,
        about: ['clan', 'equipment', 'units'],
      },
      {
        key: 'allowInnerSpherePurchases',
        appliesWhen: searchesParts,
        about: ['innerSphere', 'equipment', 'units'],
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
      { key: 'unitMarketRarityModifier', appliesWhen: hasUnitMarket },
    ],
  },
  {
    title: 'Prices',
    options: [
      {
        key: 'innerSphereUnitPriceMultiplier',
        about: ['innerSphere', 'units'],
      },
      {
        key: 'clanUnitPriceMultiplier',
        legacy: (o) => o.clanPriceMultiplier,
        about: ['clan', 'units'],
      },
      {
        key: 'mixedTechUnitPriceMultiplier',
        legacy: (o) => o.mixedTechPriceMultiplier,
        about: ['mixed', 'units'],
      },
      {
        key: 'innerSpherePartPriceMultiplier',
        about: ['innerSphere', 'equipment'],
      },
      {
        key: 'clanPartPriceMultiplier',
        legacy: (o) => o.clanPriceMultiplier,
        about: ['clan', 'equipment'],
      },
      { key: 'commonPartPriceMultiplier', about: ['equipment'] },
    ],
  },
  {
    title: 'Selling And Used Prices',
    options: [
      { key: 'sellUnits', about: ['units'] },
      { key: 'sellParts', about: ['equipment'] },
      { key: 'usedPriceQualityA', legacy: legacyUsedPrice('A') },
      { key: 'usedPriceQualityB', legacy: legacyUsedPrice('B') },
      { key: 'usedPriceQualityC', legacy: legacyUsedPrice('C') },
      { key: 'usedPriceQualityD', legacy: legacyUsedPrice('D') },
      { key: 'usedPriceQualityE', legacy: legacyUsedPrice('E') },
      { key: 'usedPriceQualityF', legacy: legacyUsedPrice('F') },
      { key: 'damagedEquipmentMultiplier' },
      { key: 'unrepairablePartsValueMultiplier' },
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
      { key: 'healingWaitingPeriod' },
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
      {
        key: 'turnoverCommanderImmune',
        whenAbsent: false,
        appliesWhen: leaves,
      },
      { key: 'automaticAwards', whenAbsent: false },
      ...awardSwitches,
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
    title: 'Force Organization',
    options: [
      { key: 'maxUnitsPerLance' },
      { key: 'allowMixedFormations' },
      { key: 'enforceFormationRules' },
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
      {
        key: 'allowPilotCapture',
        appliesWhen: (o) => o.usePrisonerEvents !== false,
      },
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

/** An option's saved value, or one part's; undefined when none is saved. */
function savedValue(
  options: ICampaignOptions,
  { key, part, legacy }: IWorkingOption,
): CampaignOptionValue | undefined {
  return (part ? part.read(options) : (options[key] ?? legacy?.(options))) as
    | CampaignOptionValue
    | undefined;
}

function fieldOf(
  options: ICampaignOptions,
  option: IWorkingOption,
): ICampaignOptionField {
  const { key, choices, whenAbsent, part } = option;
  const listed = entryAt(OPTION_META, key);
  const meta: ICampaignOptionMeta = part
    ? {
        ...listed,
        label: part.label,
        description: part.description,
        type: 'boolean',
      }
    : listed;
  const id = part?.id ?? key;
  const value = (savedValue(options, option) ??
    whenAbsent ??
    meta.defaultValue) as CampaignOptionValue;
  if (!choices) return { id, meta, value };
  return {
    id,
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
  const current = withPartLimits(options);
  return SECTIONS.map(({ title, options: section }) => ({
    title,
    fields: section
      .filter(({ appliesWhen }) => appliesWhen?.(current) ?? true)
      .map((option) => fieldOf(current, option)),
  }));
}

const workingOption = (id: string): IWorkingOption | undefined =>
  SECTIONS.flatMap((section) => section.options).find(
    ({ key, part }) => (part?.id ?? key) === id,
  );

/** The options with one field's value changed. */
export function campaignOptionsWith(
  options: ICampaignOptions,
  id: string,
  value: CampaignOptionValue,
): ICampaignOptions {
  const option = workingOption(id);
  if (!option) return options;
  const current = withPartLimits(options);
  return option.part
    ? option.part.write(current, value === true)
    : { ...current, [option.key]: value };
}

/** The value a preset file holds for a field, or undefined when it has none. */
export function campaignPresetValue(
  preset: Partial<ICampaignOptions>,
  id: string,
): CampaignOptionValue | undefined {
  const option = workingOption(id);
  return option && savedValue(preset as ICampaignOptions, option);
}

/** Why a value cannot be set, or undefined when it can. */
export function campaignOptionRefusal(
  options: ICampaignOptions,
  id: string,
  value: CampaignOptionValue,
): string | undefined {
  const field = campaignOptionSections(options)
    .flatMap(({ fields }) => fields)
    .find((one) => one.id === id);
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
