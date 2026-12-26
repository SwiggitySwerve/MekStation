import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

/**
 * When an option changes something, each with the sentence that says what to
 * do first while it does not.
 */
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { activeAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { entryAt } from '@/utils/indexed';

import type { IWorkingOption } from './workingOption';

import { OPTION_META } from '../CampaignOptionGroup';
import { paysForFood, paysForHousing } from './foodAndHousing';

type Condition = Required<Pick<IWorkingOption, 'needs'>>;
type Test = (options: ICampaignOptions) => boolean;

const label = (key: keyof ICampaignOptions): string =>
  entryAt(OPTION_META, key).label;

/** Applies when the test passes; the sentence names `waitsFor`. */
const when = (
  applies: Test,
  text: string,
  ...waitsFor: readonly (keyof ICampaignOptions)[]
): Condition => {
  const need = { text, waitsFor };
  return { needs: (options) => (applies(options) ? undefined : need) };
};
/** Applies while this switch is on. */
const turnedOn = (applies: Test, key: keyof ICampaignOptions): Condition =>
  when(applies, `Turn on ${label(key)} first.`, key);
/** Applies while this number is not 0. */
const aboveZero = (applies: Test, key: keyof ICampaignOptions): Condition =>
  when(applies, `Set ${label(key)} above 0 first.`, key);
/** Applies when all of these do; until then names only the first that fails. */
const inOrder = (...steps: readonly Condition[]): Condition => ({
  needs: (options) => {
    for (const step of steps) {
      const need = step.needs(options);
      if (need) return need;
    }
    return undefined;
  },
});

/** The books are closed at some time, and somebody is told. */
export const booksClose = when(
  (o) => !['forever', 'calendar'].includes(o.financialYear ?? 'calendar'),
  `Set ${label('financialYear')} to a length first.`,
  'financialYear',
);
export const salaries = turnedOn((o) => o.payForSalaries, 'payForSalaries');
export const maintained = turnedOn(
  (o) => o.payForMaintenance,
  'payForMaintenance',
);
export const checked = turnedOn(
  (o) => !!o.checkMaintenance,
  'checkMaintenance',
);
export const paidByRole = turnedOn(
  (o) => o.useRoleBasedSalaries,
  'useRoleBasedSalaries',
);
export const overheads = inOrder(paidByRole, salaries);
export const taxed = inOrder(
  paidByRole,
  turnedOn((o) => o.useTaxes, 'useTaxes'),
);
export const lends = turnedOn((o) => o.useLoanSystem, 'useLoanSystem');
export const shares = turnedOn(
  (o) => o.useShareSystem === true,
  'useShareSystem',
);
export const paysParts = when(
  (o) => o.payForRepairs || o.payForAmmunition,
  `Turn on ${label('payForRepairs')} or ${label('payForAmmunition')} first.`,
  'payForRepairs',
  'payForAmmunition',
);
export const paysRefits = turnedOn((o) => o.payForRepairs, 'payForRepairs');
const cheaperPlanets = turnedOn(
  (o) => o.usePlanetaryCostReductions === true,
  'usePlanetaryCostReductions',
);
export const cheaperRefits = inOrder(paysRefits, cheaperPlanets);
export const cheaperUpkeep = inOrder(maintained, cheaperPlanets);
export const restocks = turnedOn((o) => !!o.restockParts, 'restockParts');
export const searches = turnedOn(
  (o) => o.useAcquisitionSystem === true,
  'useAcquisitionSystem',
);
/** Whether a part can be had depends on the year. */
export const yearsCount = inOrder(
  searches,
  when(
    (o) => o.limitByYear || o.noExtinctParts === true,
    `Turn on ${label('limitByYear')} or ${label('noExtinctParts')} first.`,
    'limitByYear',
    'noExtinctParts',
  ),
);
export const planetCounts = inOrder(
  searches,
  turnedOn((o) => o.planetAffectsParts === true, 'planetAffectsParts'),
);
/** Somebody does the searching, so it matters who may. */
export const someoneSearches = inOrder(
  searches,
  when(
    (o) => (o.partSearchSkill ?? 'nobody') !== 'nobody',
    `Set ${label('partSearchSkill')} to a skill first.`,
    'partSearchSkill',
  ),
);
export const paidBySkill = inOrder(
  paidByRole,
  when(
    (o) => o.salaryExperienceRule === 'skill',
    `Set ${label('salaryExperienceRule')} to skill first.`,
    'salaryExperienceRule',
  ),
);
export const leaving = turnedOn((o) => o.useTurnover, 'useTurnover');
export const serviceBonus = inOrder(
  leaving,
  turnedOn((o) => o.payoutServiceBonus !== false, 'payoutServiceBonus'),
);
export const runningCosts = turnedOn(
  (o) => o.peacetimeCosts === true,
  'peacetimeCosts',
);
export const paidHires = turnedOn(
  (o) => o.payForRecruitment !== false,
  'payForRecruitment',
);
export const hiredByTraining = inOrder(
  paidHires,
  when(
    (o) => o.hirePriceRule === 'training',
    `Set ${label('hirePriceRule')} to training first.`,
    'hirePriceRule',
  ),
);
export const paidJourneys = turnedOn(
  (o) => o.payForTransport !== false,
  'payForTransport',
);
export const paidTraining = turnedOn(
  (o) => o.trainingCostsMoney === true,
  'trainingCostsMoney',
);
export const contractsOffered = turnedOn(
  (o) => o.contractMarketMethod === 'atb_monthly',
  'contractMarketMethod',
);
/** Pay by unit type takes the place of the basis. */
export const paidByBasis = inOrder(
  contractsOffered,
  when(
    (o) => o.contractPayByUnitType !== true,
    `Turn off ${label('contractPayByUnitType')} first.`,
    'contractPayByUnitType',
  ),
);
/**
 * Unit values count: set ones by type, unit prices chosen, or unit prices as a
 * part of the running costs' base.
 */
export const paidByEquipment = inOrder(
  contractsOffered,
  when(
    (o) =>
      o.contractPayByUnitType === true ||
      o.contractPayBasis === 'equipment' ||
      (o.contractPayBasis === 'payroll' && o.peacetimeCosts === true),
    `Set ${label('contractPayBasis')} to unit prices first.`,
    'contractPayBasis',
  ),
);
export const contractPayBySomething = inOrder(
  contractsOffered,
  when(
    (o) =>
      o.contractPayByUnitType === true ||
      o.contractPayBasis === 'equipment' ||
      o.contractPayBasis === 'payroll',
    `Set ${label('contractPayBasis')} to unit prices or payroll first.`,
    'contractPayBasis',
  ),
);
export const standing = turnedOn(
  (o) => o.trackFactionStanding,
  'trackFactionStanding',
);
export const housed = inOrder(
  paidByRole,
  when(
    (o) => paysForFood(o) || paysForHousing(o),
    `Turn on ${label('payForFood')} or ${label('payForHousing')} first.`,
    'payForFood',
    'payForHousing',
  ),
  standing,
);
export const clanHarder = inOrder(
  planetCounts,
  turnedOn((o) => !!o.clanPartsPenalty, 'clanPartsPenalty'),
);
export const clanHarderButFound = inOrder(
  clanHarder,
  when(
    (o) => o.noClanPartsFromInnerSphere !== true,
    `Turn off ${label('noClanPartsFromInnerSphere')} first.`,
    'noClanPartsFromInnerSphere',
  ),
);
export const recruitsOffered = turnedOn(
  (o) => (o.personnelMarketStyle ?? 'disabled') !== 'disabled',
  'personnelMarketStyle',
);
export const unitsOffered = turnedOn(
  (o) => o.unitMarketMethod === 'atb_monthly',
  'unitMarketMethod',
);
/** The two technology limits hold for searched parts and for offered units. */
export const buysByTechnology = when(
  (o) =>
    o.useAcquisitionSystem === true || o.unitMarketMethod === 'atb_monthly',
  `Turn on ${label('useAcquisitionSystem')} or ${label('unitMarketMethod')} first.`,
  'useAcquisitionSystem',
  'unitMarketMethod',
);
export const killsCount = aboveZero((o) => o.killXPAward !== 0, 'killXPAward');
export const trains = aboveZero((o) => o.vocationalXP !== 0, 'vocationalXP');
export const worksForXP = aboveZero((o) => o.taskXP !== 0, 'taskXP');
export const officeXP = aboveZero((o) => !!o.adminXP, 'adminXP');
export const tires = turnedOn((o) => o.useFatigue === true, 'useFatigue');
export const theatres = turnedOn(
  (o) => o.useMASHTheatres === true,
  'useMASHTheatres',
);
export const standardMedicine = when(
  (o) =>
    o.medicalSystem !== MedicalSystem.ADVANCED &&
    o.medicalSystem !== MedicalSystem.ALTERNATE,
  `Set ${label('medicalSystem')} to Standard first.`,
  'medicalSystem',
);
/** What Alternate Medical does not read: its injuries heal by the roll. */
export const restHeals = when(
  (o) => o.medicalSystem !== MedicalSystem.ALTERNATE,
  `Set ${label('medicalSystem')} to Standard or Advanced first.`,
  'medicalSystem',
);
export const weeklyBattles = turnedOn(
  (o) => o.useAtBScenarios === true,
  'useAtBScenarios',
);
/** The enemy brings vehicles; until then every lance is all 'Mechs. */
export const enemyVehicles = when(
  (o) => (o.enemyMixedLances ?? 0) + (o.enemyVehicleLances ?? 0) > 0,
  `Set ${label('enemyMixedLances')} or ${label('enemyVehicleLances')} above 0 first.`,
  'enemyMixedLances',
  'enemyVehicleLances',
);
/** A force is stood down from the weekly battles, by people who tire. */
export const standsDown = inOrder(tires, weeklyBattles);
export const prisoners = turnedOn(
  (o) => o.usePrisonerEvents !== false,
  'usePrisonerEvents',
);
export const events = turnedOn((o) => o.useRandomEvents, 'useRandomEvents');
export const awards = turnedOn(
  (o) => activeAutoAwardConfig(o) !== null,
  'automaticAwards',
);
