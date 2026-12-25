/**
 * What lenders ask of a company. MekHQ e7adc2c6f: the average experience of the
 * people sets the lowest interest, the longest term and what a loan is secured
 * by (NewLoanDialog.java:116, Loan.java:313-383). What the company owns, less
 * what other loans have pledged, must cover that (Finances.java:722).
 *
 * MekHQ lets the player choose the interest or the security, and works out the
 * other. Here the interest is chosen. A loan here charges its interest once for
 * the whole term, where MekHQ charges it by the year.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { formatCBills } from '@/types/campaign/Money';

import { averageExperience } from '../turnover/modifiers';
import { companyValue } from './companyValue';

const DAYS_PER_YEAR = 365;

/** Percentages: interest from lowest to usual, security from lowest to usual. */
interface ITerms {
  readonly interest: readonly [lowest: number, usual: number];
  readonly security: readonly [lowest: number, usual: number];
  /** Security added for each percent of interest under the usual. */
  readonly perPercentLess: number;
  /** Percent of interest over the usual that takes one off the security. */
  readonly percentPerLess: number;
}

const NOBODY: ITerms = {
  interest: [15, 35],
  security: [60, 80],
  perPercentLess: 15,
  percentPerLess: 2,
};
const COMMON: ITerms = {
  interest: [10, 20],
  security: [40, 60],
  perPercentLess: 15,
  percentPerLess: 2,
};
const ELITE: ITerms = {
  interest: [5, 15],
  security: [20, 40],
  perPercentLess: 10,
  percentPerLess: 1,
};

/** By `averageExperience`, which has no Ultra-Green people here. */
const NAMES = ['', '', 'Green', 'Regular', 'Veteran', 'Elite'];

export interface ILoanLimits {
  /** The company's average experience; absent when nobody counts. */
  readonly experience?: string;
  /** In percent. */
  readonly lowestInterest: number;
  readonly longestYears: number;
  readonly longestDays: number;
  /** What the company owns, and what of it other loans have pledged. */
  readonly owned: number;
  readonly pledged: number;
  /** Percent of the loan that must be pledged at this interest. */
  readonly securityAt: (interestPercent: number) => number;
  /** The largest loan at this interest, in C-bills. */
  readonly mostAt: (interestPercent: number) => number;
}

/** Undefined while the campaign's loans have no limits. */
export function loanLimits(
  campaign: ICampaignWithCommand,
  roster: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
): ILoanLimits | undefined {
  if (!campaign.options.loanLimits) return undefined;
  const rating = averageExperience(roster, pilots);
  const terms = rating < 1 ? NOBODY : rating < 5 ? COMMON : ELITE;
  const [lowest, usual] = terms.interest;
  const [leastSecurity, usualSecurity] = terms.security;
  const longestYears = Math.max(1, rating);
  const { units, parts } = companyValue(campaign);
  const owned = units + parts;
  const pledged = (campaign.loans ?? [])
    .filter(({ status }) => status === 'active')
    .reduce((total, { collateral = 0 }) => total + collateral, 0);
  const securityAt = (interestPercent: number) => {
    const over = Math.max(lowest, interestPercent) - usual;
    return over < 0
      ? Math.ceil(usualSecurity - over * terms.perPercentLess)
      : Math.max(
          leastSecurity,
          usualSecurity - Math.floor(over / terms.percentPerLess),
        );
  };
  return {
    ...(rating > 0 && { experience: NAMES[rating] }),
    lowestInterest: lowest,
    longestYears,
    longestDays: longestYears * DAYS_PER_YEAR,
    owned,
    pledged,
    securityAt,
    mostAt: (interestPercent) =>
      Math.floor(
        (Math.max(0, owned - pledged) * 100) / securityAt(interestPercent),
      ),
  };
}

/** A fraction such as 0.1 as a percentage, without the error of the division. */
const percentOf = (rate: number) => Math.round(rate * 1e6) / 1e4;

/** What a loan of this size pledges, in C-bills. */
export function loanCollateral(
  limits: ILoanLimits,
  principal: number,
  interestRate: number,
): number {
  return Math.ceil(
    (principal * limits.securityAt(percentOf(interestRate))) / 100,
  );
}

/** Why lenders refuse this loan; undefined when they agree. */
export function loanRefusal(
  limits: ILoanLimits,
  loan: {
    readonly principal: number;
    readonly interestRate: number;
    readonly termDays: number;
  },
): string | undefined {
  const interest = percentOf(loan.interestRate);
  if (interest < limits.lowestInterest)
    return `Lenders ask for at least ${limits.lowestInterest}% interest.`;
  if (loan.termDays > limits.longestDays)
    return `Lenders give at most ${limits.longestDays.toLocaleString('en-US')} days.`;
  const most = limits.mostAt(interest);
  return loan.principal > most
    ? `At ${interest}% interest lenders give at most ${formatCBills(most)}.`
    : undefined;
}
