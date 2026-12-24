/** The sections of the Options page about money, parts and upkeep. */
import type {
  ICampaignOptions,
  StockKind,
} from '@/types/campaign/CampaignOptions';

import { ALL_RULES_LEVELS, RULES_LEVEL_ORDER } from '@/types/enums/RulesLevel';

import type {
  IOptionSection,
  IWorkingOption,
  OptionSubject,
} from './workingOption';

import * as on from './campaignOptionConditions';
import { PAY_ROLES } from './payRoles';
import { PLANET_RATINGS } from './planetRatings';
import { LEGACY_QUALITY_PRICE, type UsedPriceQuality } from './usedPrices';

const UNITS: readonly OptionSubject[] = ['units'];
const PARTS: readonly OptionSubject[] = ['equipment'];
const BOTH: readonly OptionSubject[] = ['units', 'equipment'];
const CLAN_PARTS: readonly OptionSubject[] = ['clan', 'equipment'];

/** An older save has one used price, for quality D, and derives the others. */
const usedPrice = (quality: UsedPriceQuality) => ({
  key: `usedPriceQuality${quality}` as const,
  about: BOTH,
  legacy: (o: Partial<ICampaignOptions>) =>
    o.usedEquipmentMultiplier === undefined
      ? undefined
      : o.usedEquipmentMultiplier * LEGACY_QUALITY_PRICE[quality],
});

/** An older save has one level, for armor and ammunition. */
const ONE_LEVEL: Pick<IWorkingOption, 'legacy' | 'whenAbsent'> = {
  legacy: (o) => o.restockLevelPercent,
  whenAbsent: 100,
};

/** One kind's stock level. An older save keeps none of the other kinds. */
const stock = (
  kind: StockKind,
  older: typeof ONE_LEVEL = { whenAbsent: 0 },
): IWorkingOption => ({
  key: `restock${kind}Percent`,
  about: PARTS,
  ...older,
  ...on.restocks,
});

export const MONEY_SECTIONS: readonly IOptionSection[] = [
  {
    // The Options page shows these six as the first rows of the group prices.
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
        about: CLAN_PARTS,
      },
      { key: 'commonPartPriceMultiplier', about: PARTS },
    ],
  },
  {
    title: 'Selling And Used Prices',
    options: [
      { key: 'sellUnits', about: UNITS },
      { key: 'sellParts', about: PARTS },
      usedPrice('A'),
      usedPrice('B'),
      usedPrice('C'),
      usedPrice('D'),
      usedPrice('E'),
      usedPrice('F'),
      { key: 'damagedEquipmentMultiplier', about: BOTH },
      {
        key: 'unrepairablePartsValueMultiplier',
        // An older save pays the damaged price for a wreck.
        legacy: (o) => o.damagedEquipmentMultiplier,
        about: BOTH,
      },
    ],
  },
  {
    title: 'Buying Parts',
    options: [
      { key: 'payForRepairs', about: BOTH },
      { key: 'payForAmmunition', about: PARTS },
      { key: 'acquisitionCostMultiplier', about: PARTS, ...on.paysParts },
      {
        key: 'mixedTechPartPriceMultiplier',
        legacy: (o) => o.mixedTechPriceMultiplier,
        about: ['mixed', 'equipment'],
      },
      { key: 'repairCostMultiplier', about: UNITS, ...on.paysRefits },
      { key: 'cancelledOrderRefundMultiplier', whenAbsent: 1, about: PARTS },
      {
        key: 'usePlanetaryCostReductions',
        whenAbsent: false,
        about: UNITS,
      },
      {
        key: 'planetaryCostReductionsOnContract',
        whenAbsent: false,
        about: UNITS,
        ...on.cheaperRefits,
      },
      {
        key: 'planetaryCostReductionsForMaintenance',
        whenAbsent: false,
        about: UNITS,
        ...on.cheaperUpkeep,
      },
      { key: 'restockParts', about: PARTS },
    ],
  },
  {
    title: 'Stock Levels',
    options: [
      stock('Armor', ONE_LEVEL),
      stock('Ammunition', ONE_LEVEL),
      stock('HeatSink'),
      stock('Weapon'),
      stock('JumpJet'),
      stock('Actuator'),
      stock('HeadComponent'),
      stock('Engine'),
      stock('Gyro'),
      stock('MekHead'),
      stock('MekLocation'),
      stock('NonRepairableLocation'),
      stock('Other'),
    ],
  },
  {
    title: 'Finding Parts',
    options: [
      { key: 'useAcquisitionSystem', about: PARTS },
      {
        key: 'acquisitionTransitUnit',
        about: PARTS,
        ...on.searches,
        choices: [
          { value: 'day', label: 'Days' },
          { value: 'week', label: 'Weeks' },
          { value: 'month', label: 'Months' },
        ],
      },
      {
        key: 'partSearchSkill',
        // An older save rolls at fixed odds, whoever is hired.
        whenAbsent: 'nobody',
        about: PARTS,
        ...on.searches,
        choices: [
          { value: 'anyTech', label: 'Technicians' },
          { value: 'administration', label: 'Administrators' },
          { value: 'negotiation', label: 'Negotiators' },
          { value: 'nobody', label: 'Nobody, At Fixed Odds' },
        ],
      },
      {
        key: 'partSearchPeople',
        about: PARTS,
        ...on.someoneSearches,
        choices: [
          { value: 'support', label: 'Support Staff' },
          { value: 'everyone', label: 'Everyone With The Skill' },
          { value: 'administrators', label: 'Only Administrators' },
        ],
      },
      { key: 'maxAcquisitions', about: PARTS, ...on.searches },
      { key: 'partSearchWaitDays', about: PARTS, ...on.searches },
      { key: 'holdDeliveriesInTransit', about: BOTH },
      { key: 'compatibleAmmunition', about: PARTS },
      { key: 'planetAffectsParts', about: PARTS, ...on.searches },
      {
        key: 'partSearchJumps',
        whenAbsent: 0,
        about: PARTS,
        ...on.planetCounts,
      },
      {
        key: 'noClanTradeWithOthers',
        whenAbsent: false,
        about: CLAN_PARTS,
        ...on.planetCounts,
      },
      { key: 'reportEveryPlanetSearched', about: PARTS, ...on.planetCounts },
      { key: 'clanPartsPenalty', about: CLAN_PARTS, ...on.planetCounts },
      {
        key: 'noClanPartsFromInnerSphere',
        whenAbsent: false,
        about: CLAN_PARTS,
        ...on.clanHarder,
      },
      {
        key: 'clanPartsFromInnerSpherePenalty',
        about: CLAN_PARTS,
        ...on.clanHarderButFound,
      },
      { key: 'clanAcquisitionPenalty', about: CLAN_PARTS, ...on.searches },
      {
        key: 'innerSphereAcquisitionPenalty',
        about: ['innerSphere', 'equipment'],
        ...on.searches,
      },
      {
        key: 'techLevel',
        about: PARTS,
        ...on.searches,
        choices: ALL_RULES_LEVELS.map((level) => ({
          value: RULES_LEVEL_ORDER[level],
          label: level,
        })),
      },
      { key: 'variableTechLevel', about: PARTS, ...on.searches },
      { key: 'limitByYear', about: PARTS, ...on.searches },
      { key: 'noExtinctParts', about: PARTS, ...on.searches },
      { key: 'restrictPartsByMission', about: PARTS, ...on.searches },
      {
        key: 'allowClanEquipment',
        about: ['clan', 'equipment', 'units'],
        ...on.buysByTechnology,
      },
      {
        key: 'allowInnerSpherePurchases',
        about: ['innerSphere', 'equipment', 'units'],
        ...on.buysByTechnology,
      },
      { key: 'publishedRefitsOnly', about: UNITS },
    ],
  },
  {
    title: 'Planet Ratings',
    options: PLANET_RATINGS.map(({ id }) => ({
      key: `partSearch${id}` as const,
      about: PARTS,
      ...on.planetCounts,
    })),
  },
  {
    title: 'Unit Market',
    options: [
      {
        key: 'unitMarketMethod',
        about: UNITS,
        choices: [
          { value: 'atb_monthly', label: 'On' },
          { value: 'none', label: 'Off' },
        ],
      },
      { key: 'unitMarketRarityModifier', about: UNITS, ...on.unitsOffered },
      { key: 'randomUnitQuality', about: UNITS, ...on.unitsOffered },
      { key: 'payForUnits', about: UNITS, ...on.unitsOffered },
      {
        key: 'reportMarketRestock',
        whenAbsent: false,
        about: UNITS,
        ...on.unitsOffered,
      },
      {
        key: 'instantUnitMarketDelivery',
        whenAbsent: true,
        about: UNITS,
        ...on.unitsOffered,
      },
    ],
  },
  {
    title: 'Maintenance',
    options: [
      { key: 'payForMaintenance', about: UNITS },
      {
        key: 'maintenanceCostMethod',
        whenAbsent: 'flat',
        about: UNITS,
        choices: [
          { value: 'flat', label: 'The Same For Every Unit' },
          { value: 'byUnit', label: 'By Kind And Weight, As In MekHQ' },
          { value: 'byPrice', label: "A Share Of The Unit's Price" },
        ],
        ...on.maintained,
      },
      { key: 'maintenanceCostMultiplier', about: UNITS, ...on.maintained },
      {
        key: 'combatMaintenanceCostMultiplier',
        // An older save pays the same every day.
        whenAbsent: 0.25,
        about: UNITS,
        ...on.maintained,
      },
      {
        key: 'transitMaintenanceCostMultiplier',
        whenAbsent: 1,
        about: UNITS,
        ...on.maintained,
      },
      {
        key: 'techniciansMaintainInfantry',
        whenAbsent: true,
        about: UNITS,
      },
      { key: 'maintenanceOnContract', about: UNITS },
      { key: 'maintenanceOffContract', about: UNITS },
      { key: 'maintenanceInTransit', about: UNITS },
      { key: 'checkMaintenance', about: UNITS },
      { key: 'maintenanceCycleDays', about: UNITS, ...on.checked },
      { key: 'maintenanceCheckModifier', about: UNITS, ...on.checked },
      {
        key: 'defaultMaintenanceTime',
        whenAbsent: 1,
        about: UNITS,
        ...on.checked,
      },
      { key: 'maintenanceByQuality', about: UNITS, ...on.checked },
      { key: 'useEraMods', about: UNITS, ...on.checked },
      { key: 'gentleMaintenanceDamage', about: UNITS, ...on.checked },
      { key: 'logMaintenance', about: UNITS, ...on.checked },
      { key: 'qualityNamesReversed', about: UNITS },
    ],
  },
  {
    title: 'Pay And Upkeep',
    options: [
      { key: 'payForSalaries' },
      { key: 'salaryMultiplier', ...on.salaries },
      { key: 'useRoleBasedSalaries' },
      { key: 'payForSecondaryRole', ...on.paidByRole },
      { key: 'overheadPercent', ...on.overheads },
      { key: 'useFoodAndHousing', ...on.paidByRole },
      { key: 'standingChangesHousing', whenAbsent: false, ...on.housed },
      { key: 'useTaxes', ...on.paidByRole },
      { key: 'taxRate', ...on.taxed },
      {
        key: 'taxFrequency',
        ...on.taxed,
        choices: [
          { value: 'monthly', label: 'Monthly' },
          { value: 'quarterly', label: 'Quarterly' },
          { value: 'annually', label: 'Yearly' },
        ],
      },
      { key: 'peacetimeCosts' },
      { key: 'peacetimeCostsShown', ...on.runningCosts },
      { key: 'runningCostsByTechnology', ...on.runningCosts },
      { key: 'payForRecruitment' },
      {
        key: 'hirePriceRule',
        whenAbsent: 'table',
        ...on.paidHires,
        choices: [
          { value: 'salary', label: 'Two Monthly Salaries' },
          { value: 'training', label: 'Training' },
          { value: 'table', label: 'Fixed Prices' },
        ],
      },
      { key: 'hireTrainingMultiplier', ...on.hiredByTraining },
      { key: 'trainingCostsMoney' },
      { key: 'trainingCostMultiplier', ...on.paidTraining },
      { key: 'payForTransport' },
      { key: 'useLoanSystem' },
      { key: 'defaultLoanRate', ...on.lends },
      { key: 'useShareSystem', whenAbsent: false },
      { key: 'sharesPercent', ...on.shares },
      { key: 'sharesForAll', ...on.shares },
    ],
  },
  {
    title: 'Base Salaries',
    options: [
      ...PAY_ROLES.map(({ id, before }) => ({
        key: `baseSalary${id}` as const,
        whenAbsent: before,
        ...on.paidByRole,
      })),
      {
        key: 'salaryExperienceRule',
        whenAbsent: 'earned',
        ...on.paidByRole,
        choices: [
          { value: 'skill', label: 'Skill' },
          { value: 'earned', label: 'Experience Points Earned' },
        ],
      },
      { key: 'salaryGreenMultiplier', ...on.paidBySkill },
      { key: 'salaryRegularMultiplier', ...on.paidBySkill },
      { key: 'salaryVeteranMultiplier', ...on.paidBySkill },
      { key: 'salaryEliteMultiplier', ...on.paidBySkill },
    ],
  },
];
