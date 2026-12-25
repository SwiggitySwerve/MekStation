/**
 * Campaign Command Selectors
 *
 * Typed read selectors over the command-tier campaign state consumed by
 * the command UI: the personnel-market hiring pool, the `campaign-finances`
 * ledger, the contract-market offers, and the loan ledger.
 *
 * These are PURE functions of an `ICampaign` — no store subscription, no
 * mutation. Command pages call them against `getCampaign()`. Every
 * selector degrades gracefully to an empty projection so a fresh campaign
 * (no market generated, no transactions, no loans) renders an empty state
 * rather than crashing.
 *
 * @module lib/campaign/campaignCommandSelectors
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ICampaignContractMarket,
  ICampaignWithCommand,
} from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';
import type { IContract } from '@/types/campaign/Mission';
import type { Transaction } from '@/types/campaign/Transaction';

import { normalizeMarketOffers } from '@/lib/campaign/markets/offerLifecycle';
import { isRosterPilotPaid } from '@/lib/campaign/personnel/statusRules';
import { loanInstalment } from '@/types/campaign/CampaignLoan';
import {
  hasContractStarted,
  isContractInert,
} from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';

/** Frozen empty offer / loan arrays — shared for a stable reference. */
const EMPTY_PERSONNEL_OFFERS: readonly IPersonnelMarketOffer[] = Object.freeze(
  [],
);
const EMPTY_CONTRACT_OFFERS: readonly IContract[] = Object.freeze([]);
const EMPTY_LOANS: readonly ICampaignLoan[] = Object.freeze([]);
const EMPTY_TRANSACTIONS: readonly Transaction[] = Object.freeze([]);

/** Frozen empty contract-market state — shared for a stable reference. */
const EMPTY_CONTRACT_MARKET: ICampaignContractMarket = Object.freeze({
  offers: EMPTY_CONTRACT_OFFERS,
  declinedOfferIds: Object.freeze([]),
});

/**
 * Project the personnel-market hiring pool. Returns an empty array when
 * the campaign has no market this cycle (empty, not error).
 *
 * @param campaign - the live campaign, or `null` when none is loaded
 */
export function selectPersonnelMarket(
  campaign: ICampaign | null,
): readonly IPersonnelMarketOffer[] {
  if (!campaign) return EMPTY_PERSONNEL_OFFERS;
  const extended = normalizeMarketOffers(campaign) as ICampaignWithCommand;
  return extended.personnelMarket ?? EMPTY_PERSONNEL_OFFERS;
}

/**
 * Read the current campaign balance. Returns `Money.ZERO` for a campaign
 * with no finances (defensive — finances are always present on a real
 * campaign).
 *
 * @param campaign - the live campaign
 */
export function selectBalance(campaign: ICampaign | null): Money {
  return campaign?.finances.balance ?? Money.ZERO;
}

/**
 * Project the `campaign-finances` transaction ledger, newest first.
 * Returns an empty array for a campaign with no recorded transactions.
 *
 * @param campaign - the live campaign
 */
export function selectTransactionLedger(
  campaign: ICampaign | null,
): readonly Transaction[] {
  const transactions = campaign?.finances.transactions;
  if (!transactions || transactions.length === 0) return EMPTY_TRANSACTIONS;
  // Newest-first: the ledger reads most-recent activity at the top.
  return [...transactions].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
}

/**
 * Count pilots who remain billable for daily salary costs.
 */
export function selectBillablePilotCount(
  pilots: readonly ICampaignRosterEntry[],
): number {
  return pilots.filter(isRosterPilotPaid).length;
}

/**
 * Sum the `dailyRepayment` of every active loan on the campaign. This is
 * the figure the daily-cost pipeline adds to the daily drain.
 *
 * @param campaign - the live campaign
 */
export function selectActiveLoanDailyRepayment(
  campaign: ICampaign | null,
): number {
  return selectLoans(campaign)
    .filter((loan) => loan.status === 'active')
    .reduce((sum, loan) => sum + Math.round(loanInstalment(loan)), 0);
}

/**
 * Project the campaign's loan ledger. Returns an empty array for a
 * campaign that has never taken a loan.
 *
 * @param campaign - the live campaign
 */
export function selectLoans(
  campaign: ICampaign | null,
): readonly ICampaignLoan[] {
  if (!campaign) return EMPTY_LOANS;
  const extended = campaign as ICampaignWithCommand;
  return extended.loans ?? EMPTY_LOANS;
}

/**
 * Project only the active loans on the campaign — the loans the Finances
 * page lists with their remaining balance and repayment schedule.
 *
 * @param campaign - the live campaign
 */
export function selectActiveLoans(
  campaign: ICampaign | null,
): readonly ICampaignLoan[] {
  return selectLoans(campaign).filter((loan) => loan.status === 'active');
}

/**
 * Get the contracts eligible for scenario generation.
 *
 * A contract is eligible when its endDate is in the future or undefined.
 * This is the end-date predicate only and does not inspect status; scenario
 * generation uses `selectActiveContracts`, which adds the ACTIVE status check.
 */
function getActiveContracts(campaign: ICampaign): readonly IContract[] {
  const now = campaign.currentDate.getTime();
  const contracts: IContract[] = [];

  Array.from(campaign.missions.values()).forEach((mission) => {
    if (!isContract(mission)) return;

    const contract = mission as IContract;
    if (!contract.endDate) {
      contracts.push(contract);
    } else {
      const endTime = new Date(contract.endDate).getTime();
      if (endTime > now) {
        contracts.push(contract);
      }
    }
  });

  return contracts;
}

/**
 * The contracts the company has signed and that are not over, those it has not
 * reached yet included (MekHQ e7adc2c6f Campaign.java:1016, with future
 * contracts). For the journey there and for plans; everything a contract does
 * asks `selectActiveContracts`.
 */
export function selectSignedContracts(
  campaign: ICampaign | null,
): readonly IContract[] {
  if (!campaign) return EMPTY_CONTRACT_OFFERS;
  // An inert contract (S1b) is neither generated against nor counted active.
  return getActiveContracts(campaign).filter(
    (contract) =>
      contract.status === MissionStatus.ACTIVE && !isContractInert(contract),
  );
}

/** The signed contracts whose time is running today. */
export function selectActiveContracts(
  campaign: ICampaign | null,
): readonly IContract[] {
  return selectSignedContracts(campaign).filter((contract) =>
    hasContractStarted(contract, campaign!.currentDate),
  );
}

/**
 * The contract the dashboard shows: a running one, else one still to start.
 */
export function selectActiveContract(
  campaign: ICampaign | null,
): IContract | null {
  return (
    selectActiveContracts(campaign)[0] ??
    selectSignedContracts(campaign)[0] ??
    null
  );
}

/**
 * Project the full contract-market state — offers plus declined-offer
 * ids. Returns a frozen empty market for a campaign with no market this
 * cycle.
 *
 * @param campaign - the live campaign
 */
function selectContractMarketState(
  campaign: ICampaign | null,
): ICampaignContractMarket {
  if (!campaign) return EMPTY_CONTRACT_MARKET;
  const extended = normalizeMarketOffers(campaign) as ICampaignWithCommand;
  return extended.contractMarket ?? EMPTY_CONTRACT_MARKET;
}

/**
 * Project the contract-market offers the player can still act on — the
 * market offers with declined offers filtered out (a declined
 * offer is hidden until the next refresh).
 *
 * @param campaign - the live campaign
 */
export function selectVisibleContractOffers(
  campaign: ICampaign | null,
): readonly IContract[] {
  const market = selectContractMarketState(campaign);
  if (market.declinedOfferIds.length === 0) return market.offers;
  const declined = new Set(market.declinedOfferIds);
  return market.offers.filter((offer) => !declined.has(offer.id));
}
