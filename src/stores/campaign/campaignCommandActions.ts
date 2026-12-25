/**
 * Campaign Command Actions
 *
 * The four small value-bearing mutations the command UI (CP2b —
 * `add-campaign-command-ui`) performs:
 *
 *  1. `hireCandidate` — hires a personnel-market candidate. A thin
 *     uses shared market eligibility and roster-store `addPilot` after the debit
 *     (design D2).
 *  2. `takeLoan` — credits the principal via a `campaign-finances`
 *     transaction and appends an `ICampaignLoan` with `dailyRepayment`
 *     fixed at creation time (design D3 / D4).
 *  3. `acceptContract` — accepts a contract-market offer. A thin
 *     call-through to the existing `mission-contracts` `acceptContract`
 *     logic (design D5).
 *  4. `declineContract` — records a declined offer id so the Contract
 *     Market page hides it until the next market refresh (design D5).
 *
 * Per design D6 every mutation routes through `useCampaignStore.updateCampaign`
 * and then marks the campaign dirty via `useCampaignPersistenceStore.markDirty()`
 * so the debounced auto-save (CP0) picks it up. No command surface writes
 * to the server directly.
 *
 * Each action re-reads the current market state at invocation: a hire or
 * accept of a market entry no longer present fails gracefully with an
 * `applied: false` result rather than corrupting campaign state
 * (design D7 — "Error state on a stale action").
 *
 * @module stores/campaign/campaignCommandActions
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignLoan } from '@/types/campaign/CampaignLoan';
import type { IContract } from '@/types/campaign/Mission';

import { partOrderRefusal } from '@/lib/campaign/acquisition/orderableParts';
import { asOrdered } from '@/lib/campaign/acquisition/searchPlaces';
import {
  addRequest,
  removeRequest,
  createAcquisitionRequest,
  normalizeShoppingList,
} from '@/lib/campaign/acquisition/shoppingList';
import {
  acceptedContractMessage,
  hiredMessage,
} from '@/lib/campaign/activity/activityMessages';
import { acceptContract as acceptContractEngine } from '@/lib/campaign/contractMarket';
import { signedContract } from '@/lib/campaign/contracts/contractArrival';
import { companyPartPrice } from '@/lib/campaign/contracts/employerSupport';
import { standingsAfterAccept } from '@/lib/campaign/factionStanding/contractStanding';
import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import {
  contractOfferRefusal,
  coopMarketActionRefusal,
  hireTransactionId,
  hiringPrice,
  localMarketRefusal,
  marketFundsRefusal,
  personnelOfferRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import { partIdFor } from '@/lib/campaign/partIdentity';
import { orderRating } from '@/lib/campaign/repair/orderedKind';
import {
  orderPriceRefusal,
  payForOrder,
  refundOrder,
} from '@/lib/campaign/repair/orderPayment';
import { forUnitOf, unitPartOrder } from '@/lib/campaign/repair/supplyPrice';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createCampaignLoan } from '@/types/campaign/CampaignLoan';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { logAction } from './campaignActionLog';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { hostChoiceRefusal } from './hostChoiceRefusal';
import { addMissionsToStore } from './missionsStoreSync';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
// This public API returns the singleton StoreApi; it is not a React hook.
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

// =============================================================================
// Campaign Mutation Surface
// =============================================================================

/**
 * Apply a campaign mutation through the live campaign store and mark the
 * campaign dirty so the persistence store's debounced auto-save fires
 * (design D6). Shared by every command action.
 *
 * The `mutate` callback returns the partial campaign update, or `null`
 * when the action could not be applied (campaign absent, stale market
 * entry) — in which case no write and no dirty-mark happens.
 *
 * @param mutate - pure transform producing the campaign update, or `null`
 * @returns `true` when a mutation was applied
 */
export function applyCampaignMutation(
  mutate: (campaign: ICampaignWithCommand) => Partial<ICampaign> | null,
): boolean {
  const store = getCampaignStoreForRoster();
  if (!store) return false;
  const campaign = store.getState().campaign as ICampaignWithCommand | null;
  if (!campaign) return false;

  const updates = mutate(campaign);
  if (!updates) return false;

  store.getState().updateCampaign(updates);
  if (updates.missions instanceof Map) {
    addMissionsToStore(store.getState().getMissionsStore?.(), updates.missions);
  }
  // Route through the persistence store so the debounced auto-save picks
  // up the change (design D6). No direct server write.
  useCampaignPersistenceStore.getState().markDirty();
  return true;
}

// =============================================================================
// Result Types
// =============================================================================

/** Result of a command action. `applied` is false on a stale/invalid action. */
export interface ICommandActionResult {
  /** True when the action mutated the campaign. */
  readonly applied: boolean;
  /** Human-readable failure reason when `applied` is false. */
  readonly reason?: string;
}

// =============================================================================
// Acquisitions - Shopping List
// =============================================================================

/** Inputs for adding an acquisition request to the campaign shopping list. */
export interface IAddAcquisitionRequestParams {
  /** Human-readable part name, e.g. "Medium Laser". */
  readonly partName: string;
  /** Quantity to acquire. */
  readonly quantity: number;
  /** Campaign availability rating. */
  readonly availability: AvailabilityRating;
  /** True for ammo/consumables, false for durable parts. */
  readonly isConsumable: boolean;
  /** Optional part id, for a part already named by a ticket. Defaults to the part name. */
  readonly partId?: string;
}

/** Result of adding an acquisition request. */
export interface IAddAcquisitionRequestResult extends ICommandActionResult {
  /** The request id that was appended when applied. */
  readonly requestId?: string;
}

function isAvailabilityRating(value: unknown): value is AvailabilityRating {
  return Object.values(AvailabilityRating).includes(
    value as AvailabilityRating,
  );
}

/** Orders move money, so only the campaign's owner places or cancels one. */
function orderChangeRefusal(campaign: ICampaign): string | undefined {
  return hostChoiceRefusal(campaign, 'Only the host can order parts.');
}

/**
 * Order a part for stores and pay for it. An order the campaign cannot pay
 * for is refused and changes nothing. The acquisition day processor remains
 * responsible for rolls, transit, delivery, and parts inventory
 * materialization; it never charges.
 */
export function addAcquisitionRequest(
  params: IAddAcquisitionRequestParams,
): IAddAcquisitionRequestResult {
  const partName = params.partName.trim();
  if (!partName) {
    return { applied: false, reason: 'Part name is required' };
  }
  if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
    return { applied: false, reason: 'Quantity must be a positive integer' };
  }
  if (!isAvailabilityRating(params.availability)) {
    return { applied: false, reason: 'Availability rating is invalid' };
  }

  let result: IAddAcquisitionRequestResult = {
    applied: false,
    reason: 'No campaign loaded',
  };

  applyCampaignMutation((campaign) => {
    const partId = partIdFor(params.partId?.trim() || partName);
    const price = companyPartPrice(campaign, partId, params.quantity);
    const refusal =
      orderChangeRefusal(campaign) ??
      partOrderRefusal(campaign, partId) ??
      unitPartOrder(campaign, partId).refusal ??
      orderPriceRefusal(campaign, price);
    if (refusal) {
      result = { applied: false, reason: refusal };
      return null;
    }
    const { ratedAs } = orderRating(campaign, partId);
    const request = asOrdered(
      campaign,
      createAcquisitionRequest({
        partId,
        partName,
        quantity: params.quantity,
        // The rating the form showed, which for a rated part is this one too.
        availability: params.availability,
        ...(ratedAs && { ratedAs }),
        isConsumable: params.isConsumable,
        ...(price > 0 ? { price } : {}),
        ...forUnitOf(campaign, partId),
      }),
    );
    result = { applied: true, requestId: request.id };
    return {
      finances: payForOrder(campaign, {
        orderId: request.id,
        price,
        type: TransactionType.PartPurchase,
        description: `Ordered ${params.quantity} ${partName}`,
      }),
      shoppingList: addRequest(
        normalizeShoppingList(
          campaign.shoppingList,
          campaign.currentDate,
          campaign.partsInventory,
        ) ?? { items: [] },
        request,
      ),
    } as Partial<ICampaign>;
  });

  return result;
}

/**
 * Remove an acquisition request from the shopping list. An order that has not
 * arrived is cancelled and what it cost comes back; a delivered one is only
 * cleared from the list, and its parts stay in stores.
 */
export function removeAcquisitionRequest(
  requestId: string,
): ICommandActionResult {
  if (!requestId) {
    return { applied: false, reason: 'Request id is required' };
  }

  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };

  applyCampaignMutation((campaign) => {
    const shoppingList = normalizeShoppingList(
      campaign.shoppingList,
      campaign.currentDate,
      campaign.partsInventory,
    ) ?? { items: [] };
    const request = shoppingList.items.find((item) => item.id === requestId);
    const refusal = !request
      ? 'Acquisition request not found'
      : request.refitOrderId && request.status !== 'delivered'
        ? 'A refit is waiting for this part. Cancel the refit in the Mech Bay.'
        : orderChangeRefusal(campaign);
    if (refusal || !request) {
      result = { applied: false, reason: refusal };
      return null;
    }
    result = { applied: true };
    return {
      finances: refundOrder(campaign, {
        orderId: request.id,
        price: request.status === 'delivered' ? 0 : (request.price ?? 0),
        description: `Cancelled ${request.quantity} ${request.partName}`,
      }),
      shoppingList: removeRequest(shoppingList, requestId),
    } as Partial<ICampaign>;
  });

  return result;
}

// =============================================================================
// Personnel — Hire
// =============================================================================

/**
 * Hire a personnel-market candidate by offer id.
 *
 * Re-reads the live personnel market, resolves the offer through the
 * shared offer lifecycle rules, debits the hire
 * price (`hiringPrice`, nothing when hiring is free) via a `campaign-finances` transaction, adds the recruit to the
 * roster store, and removes the offer from the market. Marks the
 * campaign dirty so the persistence store auto-saves (design D2 / D6).
 *
 * Fails gracefully when the offer is no longer on the market (design D7).
 *
 * @param offerId - the personnel-market offer id
 * @returns whether the hire was applied
 */
export function hireCandidate(offerId: string): ICommandActionResult {
  const store = getCampaignStore();
  const campaign: ICampaignWithCommand | null = store.getState().campaign;
  if (!campaign) return { applied: false, reason: 'No campaign loaded' };
  const blocked = localMarketRefusal(
    campaign,
    store.getState().dayAdvanceInFlight,
  );
  if (blocked) return { applied: false, reason: blocked };
  const roster = useCampaignRosterStore.getState();
  const market = campaign.personnelMarket ?? [];
  const hired = market.find((offer) => offer.id === offerId);
  const refusal = personnelOfferRefusal(campaign, hired, roster);
  if (refusal || !hired)
    return { applied: false, reason: refusal ?? 'Offer not found' };
  const cost = new Money(hiringPrice(campaign.options, hired));
  const fundsRefusal = marketFundsRefusal(campaign, cost);
  if (fundsRefusal) return { applied: false, reason: fundsRefusal };
  // A free hire has no ledger entry.
  const finances = cost.isZero()
    ? campaign.finances
    : {
        ...campaign.finances,
        ...recordTransaction(campaign.finances, {
          id: hireTransactionId(hired.id),
          type: TransactionType.Expense,
          amount: cost,
          date: campaign.currentDate,
          description: `Hired ${hired.name} (${hired.role})`,
        }),
      };
  const recruit = recruitRosterEntry(hired, campaign.currentDate);
  try {
    // Commit both first: a reentrant hire sees the consumed offer and payment.
    store.getState().updateCampaign({
      finances,
      personnelMarket: market.filter((offer) => offer.id !== offerId),
    } as Partial<ICampaign>);
    roster.addPilot(recruit);
  } catch (error) {
    store.setState({ campaign });
    useCampaignRosterStore.setState({ pilots: roster.pilots });
    return {
      applied: false,
      reason:
        error instanceof Error
          ? error.message
          : 'Could not enroll the candidate.',
    };
  }
  logAction({
    id: `act-hired-${offerId}`,
    category: 'personnel',
    message: hiredMessage(hired.name, cost.amount),
    payload: {
      pilotId: recruit.pilotId,
      pilotName: hired.name,
      event: 'hired',
    },
  });
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}

// =============================================================================
// Finances — Take Loan
// =============================================================================

/** Inputs for taking a loan. */
export interface ITakeLoanParams {
  /** C-bills to borrow. */
  readonly principal: number;
  /** Fractional interest rate over the term, e.g. `0.10`. */
  readonly interestRate: number;
  /** Loan term in days. */
  readonly termDays: number;
}

/**
 * Take a loan.
 *
 * Credits the principal to the balance via a `campaign-finances`
 * transaction and appends an `ICampaignLoan` with `dailyRepayment` fixed
 * at creation time (design D3 / D4). Marks the campaign dirty so the
 * persistence store auto-saves (design D6).
 *
 * Rejects a non-positive principal, a negative rate, or a non-positive
 * term — those would produce a nonsensical loan record (design D7).
 *
 * @param params - principal, interest rate, term
 * @returns whether the loan was taken
 */
export function takeLoan(params: ITakeLoanParams): ICommandActionResult {
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };

  // Validate inputs before touching the campaign — a bad loan request
  // fails gracefully rather than appending a corrupt loan record.
  if (params.principal <= 0) {
    return { applied: false, reason: 'Principal must be positive' };
  }
  if (params.interestRate < 0) {
    return { applied: false, reason: 'Interest rate cannot be negative' };
  }
  if (params.termDays <= 0) {
    return { applied: false, reason: 'Term must be at least one day' };
  }

  applyCampaignMutation((campaign) => {
    if (!campaign.options.useLoanSystem) {
      result = { applied: false, reason: 'Loans are off in this campaign.' };
      return null;
    }
    const loan: ICampaignLoan = createCampaignLoan({
      id: `loan-${campaign.id}-${campaign.currentDate.getTime()}-${campaign.finances.transactions.length}`,
      principal: params.principal,
      interestRate: params.interestRate,
      termDays: params.termDays,
      takenOnDate: campaign.currentDate.toISOString(),
    });

    // Credit the principal via a campaign-finances transaction (design D4).
    const principal = new Money(params.principal).rounded();
    const transaction = {
      id: `tx-loan-${loan.id}`,
      type: TransactionType.LoanDisbursement,
      amount: principal,
      date: campaign.currentDate,
      description: `Loan disbursement: ${principal.format()}`,
    };
    const finances = recordTransaction(campaign.finances, transaction);

    const nextLoans: readonly ICampaignLoan[] = [
      ...(campaign.loans ?? []),
      loan,
    ];

    result = { applied: true };
    logAction({
      id: `act-${loan.id}`,
      category: 'finances',
      message: transaction.description,
      payload: {
        event: 'income',
        amount: principal.amount,
        currency: 'C-bills',
      },
    });
    return {
      finances,
      loans: nextLoans,
    } as Partial<ICampaign>;
  });

  return result;
}

// =============================================================================
// Contract Market — Accept / Decline
// =============================================================================

/**
 * Accept a contract-market offer by id.
 *
 * Re-reads the live contract market, resolves the offer, and routes it
 * through the existing `mission-contracts` `acceptContract` logic (which
 * adds the contract to `campaign.missions` with `ACTIVE` status). Removes
 * the offer from the market pool. Marks the campaign dirty so the
 * persistence store auto-saves (design D5 / D6).
 *
 * Fails gracefully when the offer is no longer on the market (design D7).
 *
 * @param contractId - the contract-market offer id
 * @returns whether the contract was accepted
 */
export function acceptContractOffer(contractId: string): ICommandActionResult {
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };

  applyCampaignMutation((campaign) => {
    const refusal =
      localMarketRefusal(
        campaign,
        getCampaignStore().getState().dayAdvanceInFlight,
      ) ?? contractOfferRefusal(campaign, contractId);
    if (refusal) {
      result = { applied: false, reason: refusal };
      return null;
    }
    const market = campaign.contractMarket;
    const offers = market?.offers ?? [];
    // Re-read the market at invocation — a stale accept fails gracefully.
    const offer = offers.find((o) => o.id === contractId);
    if (!offer) {
      result = { applied: false, reason: 'Contract offer not found' };
      return null;
    }

    // Route through the existing mission-contracts acceptance logic
    // (design D5) — it returns a campaign with the contract added to
    // `missions`. We only need the updated `missions` map.
    const accepted: ICampaign = acceptContractEngine(
      campaign,
      signedContract(campaign, offer),
    );

    // Drop the accepted offer from the market pool.
    const nextOffers: readonly IContract[] = offers.filter(
      (o) => o.id !== contractId,
    );

    result = { applied: true };
    logAction({
      id: `act-contract-accepted-${contractId}`,
      category: 'finances',
      message: acceptedContractMessage(offer.name, offer.employerId),
      payload: {
        event: 'day-event',
        dayEventType: 'contract_accepted',
        severity: 'info',
      },
    });
    return {
      missions: accepted.missions,
      factionStandings: standingsAfterAccept(
        campaign,
        offer,
        campaign.currentDate,
      ),
      contractMarket: {
        ...market,
        offers: nextOffers,
        declinedOfferIds: (market?.declinedOfferIds ?? []).filter(
          (id) => id !== contractId,
        ),
      },
    } as Partial<ICampaign>;
  });

  return result;
}

/**
 * Decline a contract-market offer by id.
 *
 * Records the offer id in the market's `declinedOfferIds` so the Contract
 * Market page hides it until the next `contractMarketProcessor` refresh
 * (design D5). The offer record stays in `offers` — only the declined-id
 * list grows. Marks the campaign dirty so the persistence store
 * auto-saves (design D6).
 *
 * @param contractId - the contract-market offer id
 * @returns whether the decline was recorded
 */
export function declineContractOffer(contractId: string): ICommandActionResult {
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };

  applyCampaignMutation((campaign) => {
    const refusal =
      coopMarketActionRefusal(
        campaign,
        getCampaignStore().getState().dayAdvanceInFlight,
      ) ?? contractOfferRefusal(campaign, contractId);
    if (refusal) {
      result = { applied: false, reason: refusal };
      return null;
    }
    const market = campaign.contractMarket;
    const offers = market?.offers ?? [];
    const declined = market?.declinedOfferIds ?? [];

    result = { applied: true };
    return {
      contractMarket: {
        ...market,
        offers,
        declinedOfferIds: [...declined, contractId],
      },
    } as Partial<ICampaign>;
  });

  return result;
}
