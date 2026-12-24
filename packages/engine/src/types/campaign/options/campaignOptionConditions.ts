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

type Condition = Required<Pick<IWorkingOption, 'appliesWhen' | 'needs'>>;

const label = (key: keyof ICampaignOptions): string =>
  entryAt(OPTION_META, key).label;
const names = (keys: readonly (keyof ICampaignOptions)[]): string =>
  keys.map(label).join(' and ');

const when = (
  appliesWhen: Condition['appliesWhen'],
  needs: string,
): Condition => ({ appliesWhen, needs });
/** Applies while every one of these switches is on. */
const turnedOn = (
  appliesWhen: Condition['appliesWhen'],
  ...keys: readonly (keyof ICampaignOptions)[]
): Condition => when(appliesWhen, `Turn on ${names(keys)} first.`);
/** Applies while this number is not 0. */
const aboveZero = (
  appliesWhen: Condition['appliesWhen'],
  key: keyof ICampaignOptions,
): Condition => when(appliesWhen, `Set ${label(key)} above 0 first.`);

const byRole = (o: ICampaignOptions) => o.useRoleBasedSalaries;
const searching = (o: ICampaignOptions) => o.useAcquisitionSystem === true;
const clanPartsHarder = (o: ICampaignOptions) =>
  searching(o) && o.planetAffectsParts === true && !!o.clanPartsPenalty;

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
);
export const paysRefits = turnedOn((o) => o.payForRepairs, 'payForRepairs');
export const restocks = turnedOn((o) => !!o.restockParts, 'restockParts');
export const searches = turnedOn(searching, 'useAcquisitionSystem');
export const planetCounts = turnedOn(
  (o) => searching(o) && o.planetAffectsParts === true,
  'useAcquisitionSystem',
  'planetAffectsParts',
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
