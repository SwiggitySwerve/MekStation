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

type Condition = Required<
  Pick<IWorkingOption, 'appliesWhen' | 'needs' | 'waitsFor'>
>;

const label = (key: keyof ICampaignOptions): string =>
  entryAt(OPTION_META, key).label;
const names = (keys: readonly (keyof ICampaignOptions)[]): string =>
  keys.map(label).join(' and ');

const when = (
  appliesWhen: Condition['appliesWhen'],
  needs: string,
  ...waitsFor: readonly (keyof ICampaignOptions)[]
): Condition => ({ appliesWhen, needs, waitsFor });
/** Applies while every one of these switches is on. */
const turnedOn = (
  appliesWhen: Condition['appliesWhen'],
  ...keys: readonly (keyof ICampaignOptions)[]
): Condition => when(appliesWhen, `Turn on ${names(keys)} first.`, ...keys);
/** Applies while this number is not 0. */
const aboveZero = (
  appliesWhen: Condition['appliesWhen'],
  key: keyof ICampaignOptions,
): Condition => when(appliesWhen, `Set ${label(key)} above 0 first.`, key);

const byRole = (o: ICampaignOptions) => o.useRoleBasedSalaries;
const searching = (o: ICampaignOptions) => o.useAcquisitionSystem === true;
const planets = (o: ICampaignOptions) =>
  searching(o) && o.planetAffectsParts === true;
const clanPartsHarder = (o: ICampaignOptions) =>
  planets(o) && !!o.clanPartsPenalty;

export const salaries = turnedOn((o) => o.payForSalaries, 'payForSalaries');
export const maintained = turnedOn(
  (o) => o.payForMaintenance,
  'payForMaintenance',
);
export const checked = turnedOn(
  (o) => !!o.checkMaintenance,
  'checkMaintenance',
);
export const paidByRole = turnedOn(byRole, 'useRoleBasedSalaries');
export const overheads = turnedOn(
  (o) => byRole(o) && o.payForSalaries,
  'useRoleBasedSalaries',
  'payForSalaries',
);
export const taxed = turnedOn(
  (o) => byRole(o) && o.useTaxes,
  'useRoleBasedSalaries',
  'useTaxes',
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
export const restocks = turnedOn((o) => !!o.restockParts, 'restockParts');
export const searches = turnedOn(searching, 'useAcquisitionSystem');
export const planetCounts = turnedOn(
  planets,
  'useAcquisitionSystem',
  'planetAffectsParts',
);
/** Somebody does the searching, so it matters who may. */
export const someoneSearches = when(
  (o) => searching(o) && (o.partSearchSkill ?? 'nobody') !== 'nobody',
  `${searches.needs} Pick a skill for ${label('partSearchSkill')}.`,
  'useAcquisitionSystem',
  'partSearchSkill',
);
export const paidBySkill = when(
  (o) => byRole(o) && o.salaryExperienceRule === 'skill',
  `Turn on ${label('useRoleBasedSalaries')} and set ${label('salaryExperienceRule')} to skill first.`,
  'useRoleBasedSalaries',
  'salaryExperienceRule',
);
export const serviceBonus = turnedOn(
  (o) => o.useTurnover && o.payoutServiceBonus !== false,
  'useTurnover',
  'payoutServiceBonus',
);
export const runningCosts = turnedOn(
  (o) => o.peacetimeCosts === true,
  'peacetimeCosts',
);
export const hiredByTraining = when(
  (o) => o.payForRecruitment !== false && o.hirePriceRule === 'training',
  `Turn on ${label('payForRecruitment')} and set ${label('hirePriceRule')} to training first.`,
  'payForRecruitment',
  'hirePriceRule',
);
export const paidHires = turnedOn(
  (o) => o.payForRecruitment !== false,
  'payForRecruitment',
);
export const paidTraining = turnedOn(
  (o) => o.trainingCostsMoney === true,
  'trainingCostsMoney',
);
/** Unit prices count: chosen, or as a part of the running costs' base. */
export const paidByEquipment = when(
  (o) =>
    o.contractMarketMethod === 'atb_monthly' &&
    (o.contractPayBasis === 'equipment' ||
      (o.contractPayBasis === 'payroll' && o.peacetimeCosts === true)),
  `Turn on ${label('contractMarketMethod')} and set ${label('contractPayBasis')} to unit prices first.`,
  'contractMarketMethod',
  'contractPayBasis',
);
export const contractPayBySomething = when(
  (o) =>
    o.contractMarketMethod === 'atb_monthly' &&
    (o.contractPayBasis === 'equipment' || o.contractPayBasis === 'payroll'),
  `Turn on ${label('contractMarketMethod')} and set ${label('contractPayBasis')} to unit prices or payroll first.`,
  'contractMarketMethod',
  'contractPayBasis',
);
export const housed = turnedOn(
  (o) => byRole(o) && o.useFoodAndHousing && o.trackFactionStanding,
  'useRoleBasedSalaries',
  'useFoodAndHousing',
  'trackFactionStanding',
);
export const clanHarder = turnedOn(
  clanPartsHarder,
  'useAcquisitionSystem',
  'planetAffectsParts',
  'clanPartsPenalty',
);
export const clanHarderButFound = when(
  (o) => clanPartsHarder(o) && o.noClanPartsFromInnerSphere !== true,
  `${clanHarder.needs} Turn off ${label('noClanPartsFromInnerSphere')}.`,
  'useAcquisitionSystem',
  'planetAffectsParts',
  'clanPartsPenalty',
  'noClanPartsFromInnerSphere',
);
export const unitsOffered = turnedOn(
  (o) => o.unitMarketMethod === 'atb_monthly',
  'unitMarketMethod',
);
export const contractsOffered = turnedOn(
  (o) => o.contractMarketMethod === 'atb_monthly',
  'contractMarketMethod',
);
/** The two technology limits hold for searched parts and for offered units. */
export const buysByTechnology = when(
  (o) => searching(o) || o.unitMarketMethod === 'atb_monthly',
  `Turn on ${label('useAcquisitionSystem')} or ${label('unitMarketMethod')} first.`,
  'useAcquisitionSystem',
  'unitMarketMethod',
);
export const killsCount = aboveZero((o) => o.killXPAward !== 0, 'killXPAward');
export const trains = aboveZero((o) => o.vocationalXP !== 0, 'vocationalXP');
export const worksForXP = aboveZero((o) => o.taskXP !== 0, 'taskXP');
export const officeXP = aboveZero((o) => !!o.adminXP, 'adminXP');
export const leaving = turnedOn((o) => o.useTurnover, 'useTurnover');
export const tires = turnedOn((o) => o.useFatigue === true, 'useFatigue');
export const standardMedicine = when(
  (o) => o.medicalSystem !== MedicalSystem.ADVANCED,
  `Set ${label('medicalSystem')} to Standard first.`,
  'medicalSystem',
);
export const weeklyBattles = turnedOn(
  (o) => o.useAtBScenarios === true,
  'useAtBScenarios',
);
export const prisoners = turnedOn(
  (o) => o.usePrisonerEvents !== false,
  'usePrisonerEvents',
);
export const standing = turnedOn(
  (o) => o.trackFactionStanding,
  'trackFactionStanding',
);
export const events = turnedOn((o) => o.useRandomEvents, 'useRandomEvents');
export const awards = turnedOn(
  (o) => activeAutoAwardConfig(o) !== null,
  'automaticAwards',
);
