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
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPersonnelMarketOffer } from '@/types/campaign/markets/marketTypes';
import type { IContract, IMission } from '@/types/campaign/Mission';

import {
  addRequest,
  removeRequest,
  createAcquisitionRequest,
  normalizeShoppingList,
} from '@/lib/campaign/acquisition/shoppingList';
import { acceptContract as acceptContractEngine } from '@/lib/campaign/contractMarket';
import {
  contractOfferRefusal,
  hiredPilotId,
  hireTransactionId,
  localMarketRefusal,
  marketFundsRefusal,
  personnelOfferRefusal,
} from '@/lib/campaign/markets/offerLifecycle';
import { partIdFor } from '@/lib/campaign/partIdentity';
import {
  orderPriceRefusal,
  payForOrder,
  refundOrder,
} from '@/lib/campaign/repair/orderPayment';
import { supplyKindOf, supplyPrice } from '@/lib/campaign/repair/supplyPrice';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { createCampaignLoan } from '@/types/campaign/CampaignLoan';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
// This public API returns the singleton StoreApi; it is not a React hook.
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

function syncMissionsStore(missions: Map<string, IMission>): void {
  const store = getCampaignStoreForRoster();
  const missionsStore = store?.getState().getMissionsStore?.();
  if (!missionsStore) return;

  const missionState = missionsStore.getState();
  missions.forEach((mission) => {
    missionState.addMission(mission);
  });
}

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
function applyCampaignMutation(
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
    syncMissionsStore(updates.missions);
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

/** What the campaign pays for `quantity` of a part ordered for stores. */
export function orderedPartPrice(
  options: ICampaign['options'],
  part: string,
  quantity: number,
): number {
  const partId = partIdFor(part);
  return supplyPrice(options, supplyKindOf(partId), partId, quantity);
}

/** Orders move money, so only the campaign's owner places or cancels one. */
function orderChangeRefusal(campaign: ICampaign): string | undefined {
  if (campaign.coopSession?.mode === 'guest')
    return 'Only the host can order parts.';
  return getCampaignStore().getState().dayAdvanceInFlight
    ? 'Wait for the campaign clock to finish advancing.'
    : undefined;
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
    const price = orderedPartPrice(campaign.options, partId, params.quantity);
    const refusal =
      orderChangeRefusal(campaign) ?? orderPriceRefusal(campaign, price);
    if (refusal) {
      result = { applied: false, reason: refusal };
      return null;
    }
    const request = createAcquisitionRequest({
      partId,
      partName,
      quantity: params.quantity,
      availability: params.availability,
      isConsumable: params.isConsumable,
      ...(price > 0 ? { price } : {}),
    });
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
    const refusal = request
      ? orderChangeRefusal(campaign)
      : 'Acquisition request not found';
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
 * Map a personnel-market offer onto a fresh `ICampaignRosterEntry` (an
 * inline-statblock NPC entry — hired recruits have no vault `IPilot`).
 *
 * @param offer - the market offer being hired
 * @param hireDate - the campaign's current date
 */
function offerToRosterEntry(
  offer: IPersonnelMarketOffer,
  hireDate: Date,
): ICampaignRosterEntry {
  const { gunnery, piloting } = offer.skills;
  return {
    pilotId: hiredPilotId(offer.id),
    pilotName: offer.name,
    // Support staff have no combat skills to record.
    ...(gunnery !== undefined && piloting !== undefined
      ? { statblockData: { name: offer.name, gunnery, piloting } }
      : {}),
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate,
    primaryRole: offer.role,
    rankIndex: 0,
  };
}

/**
 * Hire a personnel-market candidate by offer id.
 *
 * Re-reads the live personnel market, resolves the offer through the
 * shared offer lifecycle rules, debits the hire
 * cost via a `campaign-finances` transaction, adds the recruit to the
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
  const cost = new Money(hired.hireCost);
  const fundsRefusal = marketFundsRefusal(campaign, cost);
  if (fundsRefusal) return { applied: false, reason: fundsRefusal };
  const finances = {
    ...campaign.finances,
    ...recordTransaction(campaign.finances, {
      id: hireTransactionId(hired.id),
      type: TransactionType.Expense,
      amount: cost,
      date: campaign.currentDate,
      description: `Hired ${hired.name} (${hired.role})`,
    }),
  };
  try {
    // Commit both first: a reentrant hire sees the consumed offer and payment.
    store.getState().updateCampaign({
      finances,
      personnelMarket: market.filter((offer) => offer.id !== offerId),
    } as Partial<ICampaign>);
    roster.addPilot(offerToRosterEntry(hired, campaign.currentDate));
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
    const loan: ICampaignLoan = createCampaignLoan({
      id: `loan-${campaign.id}-${campaign.currentDate.getTime()}-${campaign.finances.transactions.length}`,
      principal: params.principal,
      interestRate: params.interestRate,
      termDays: params.termDays,
      takenOnDate: campaign.currentDate.toISOString(),
    });

    // Credit the principal via a campaign-finances transaction (design D4).
    const principal = new Money(params.principal);
    const transaction = {
      id: `tx-loan-${loan.id}`,
      type: TransactionType.LoanDisbursement,
      amount: principal,
      date: campaign.currentDate,
      description: `Loan disbursement: ${principal.format()}`,
    };
    const finances = {
      transactions: [...campaign.finances.transactions, transaction],
      balance: campaign.finances.balance.add(principal),
      loans: campaign.finances.loans,
    };

    const nextLoans: readonly ICampaignLoan[] = [
      ...(campaign.loans ?? []),
      loan,
    ];

    result = { applied: true };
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
    const accepted: ICampaign = acceptContractEngine(campaign, offer);

    // Drop the accepted offer from the market pool.
    const nextOffers: readonly IContract[] = offers.filter(
      (o) => o.id !== contractId,
    );

    result = { applied: true };
    return {
      missions: accepted.missions,
      contractMarket: {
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
    const offer = offers.find((o) => o.id === contractId);
    if (!offer) {
      result = { applied: false, reason: 'Contract offer not found' };
      return null;
    }

    const declined = market?.declinedOfferIds ?? [];

    result = { applied: true };
    return {
      contractMarket: {
        offers,
        declinedOfferIds: [...declined, contractId],
      },
    } as Partial<ICampaign>;
  });

  return result;
}
