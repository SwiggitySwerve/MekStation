/**
 * Hiring, contracts and part orders. Each action checks the campaign as it is
 * now and refuses a stale one.
 *
 * @module stores/campaign/campaignCommandActions
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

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
import {
  isStorageFull,
  STORAGE_FULL,
  writeIfRoom,
} from '@/stores/utils/clientSafeStorage';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import type {
  CampaignCommitResult,
  ICampaignUpdateOptions,
  MaybePromise,
} from './useCampaignStore.types';

import { logAction } from './campaignActionLog';
import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { hostChoiceRefusal } from './hostChoiceRefusal';
import { isPromiseLike } from './maybePromise';
import { addMissionsToStore, takeBackMissions } from './missionsStoreSync';
import { restoreTradeCampaign } from './restoreTradeCampaign';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
// This public API returns the singleton StoreApi; it is not a React hook.
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

// =============================================================================
// Campaign Mutation Surface
// =============================================================================

type CampaignMutation = (
  campaign: ICampaignWithCommand,
) => Partial<ICampaign> | null;

/**
 * Apply an update to the live campaign and mark it for saving. A `null` from
 * `mutate` writes nothing. Answers what `updateCampaign` does: a co-op campaign
 * is saved at once, and a refused save takes the update back (`onceSaved`).
 */
export function applyCampaignMutation(
  mutate: CampaignMutation,
  options?: ICampaignUpdateOptions,
): MaybePromise<CampaignCommitResult | void> {
  const store = getCampaignStoreForRoster();
  if (!store) return;
  const campaign = store.getState().campaign as ICampaignWithCommand | null;
  if (!campaign) return;

  const updates = mutate(campaign);
  if (!updates) return;

  const { missions } = updates;
  // A save reads the missions from their own store, so that one changes first.
  if (missions)
    addMissionsToStore(store.getState().getMissionsStore?.(), missions);
  const saving = store.getState().updateCampaign(updates, options);
  useCampaignPersistenceStore.getState().markDirty();
  if (!missions || !isPromiseLike(saving)) return saving;
  return saving.then((saved) => {
    const { campaign: now, getMissionsStore } = store.getState();
    if (saved && !saved.committed && now?.id === campaign.id)
      takeBackMissions(getMissionsStore?.(), missions, now.missions);
    return saved;
  });
}

/** Result of a command action. `applied` is false on a stale/invalid action. */
export interface ICommandActionResult {
  /** True when the action mutated the campaign. */
  readonly applied: boolean;
  /** Human-readable failure reason when `applied` is false. */
  readonly reason?: string;
}

/**
 * `result`, or why the save did not store the action. Known at once unless a
 * co-op campaign is `saving`.
 */
export function onceSaved(
  saving: MaybePromise<CampaignCommitResult | void>,
  result: ICommandActionResult,
): MaybePromise<ICommandActionResult> {
  if (!isPromiseLike(saving)) return result;
  return saving.then((saved) => {
    if (!saved || saved.committed) return result;
    const { isConflict, recoverable, reason: why } = saved;
    const reason = why ?? 'The campaign could not be saved.';
    return {
      applied: false,
      // The server's copy can hold this very change, from a save whose answer
      // was lost. It is open now, or waits for the player to choose a copy.
      reason: isConflict
        ? 'The server has a newer copy of this campaign. Check the save status and the campaign before you try again.'
        : // A later edit can have kept the change, to be saved with it.
          recoverable
          ? `${reason.replace(/\.?$/, '.')} Check the save status before you try again.`
          : reason,
    };
  });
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
 * The Acquisitions and Repair Bay actions call saveTrade once for the whole
 * order. A second save could acknowledge the rollback of a refused first one.
 */
function stageOrderChange(mutate: CampaignMutation): void {
  applyCampaignMutation(mutate, { saveWithTrade: true });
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

  stageOrderChange((campaign) => {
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

  stageOrderChange((campaign) => {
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

/** Hire a personnel-market offer; refused when it is no longer on the market. */
export function hireCandidate(
  offerId: string,
  log: typeof logAction = logAction,
): ICommandActionResult {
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
  const saveBefore = useCampaignPersistenceStore.getState();
  try {
    // Commit both first: a reentrant hire sees the consumed offer and payment.
    store.getState().updateCampaign({
      finances,
      personnelMarket: market.filter((offer) => offer.id !== offerId),
    } as Partial<ICampaign>);
    roster.addPilot(recruit);
  } catch (error) {
    // A full cache throws after the store changes. Restore the roster first
    // so the campaign can say whether its cached roster is up to date.
    if (useCampaignRosterStore.getState().pilots !== roster.pilots)
      writeIfRoom(() =>
        useCampaignRosterStore.setState({ pilots: roster.pilots }),
      );
    restoreTradeCampaign(campaign.id, saveBefore, () =>
      store.setState({ campaign }),
    );
    return {
      applied: false,
      reason:
        error instanceof Error
          ? error.message
          : 'Could not enroll the candidate.',
    };
  }
  log({
    campaign,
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
// Contract Market — Accept / Decline
// =============================================================================

/**
 * Accept a contract-market offer; refused when it is no longer on the market.
 * Solo only, so the answer is there at once: a co-op campaign's host signs.
 */
export function acceptContractOffer(contractId: string): ICommandActionResult {
  let entry: Parameters<typeof logAction>[0] | undefined;
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };

  const sign: CampaignMutation = (campaign) => {
    const refusal =
      localMarketRefusal(
        campaign,
        getCampaignStore().getState().dayAdvanceInFlight,
      ) ?? contractOfferRefusal(campaign, contractId);
    const market = campaign.contractMarket;
    const offers = market?.offers ?? [];
    const offer = offers.find((o) => o.id === contractId);
    if (refusal || !offer) {
      result = {
        applied: false,
        reason: refusal ?? 'Contract offer not found',
      };
      return null;
    }

    const accepted: ICampaign = acceptContractEngine(
      campaign,
      signedContract(campaign, offer),
    );

    result = { applied: true };
    entry = {
      campaign,
      id: `act-contract-accepted-${contractId}`,
      category: 'finances',
      message: acceptedContractMessage(offer.name, offer.employerId),
      payload: {
        event: 'day-event',
        dayEventType: 'contract_accepted',
        severity: 'info',
      },
    };
    return {
      missions: accepted.missions,
      finances: accepted.finances,
      factionStandings: standingsAfterAccept(
        campaign,
        offer,
        campaign.currentDate,
      ),
      contractMarket: {
        ...market,
        offers: offers.filter((o) => o.id !== contractId),
        declinedOfferIds: (market?.declinedOfferIds ?? []).filter(
          (id) => id !== contractId,
        ),
      },
    } as Partial<ICampaign>;
  };

  const store = getCampaignStore();
  const { campaign: before, getMissionsStore } = store.getState();
  const missions = getMissionsStore();
  const held = missions?.getState().missions;
  const saveBefore = useCampaignPersistenceStore.getState();
  try {
    applyCampaignMutation(sign);
  } catch (error) {
    if (!before || !isStorageFull(error)) throw error;
    // A full storage throws after a store changed. A contract that only one of
    // the two holds would be lost, or free, with the next save.
    writeIfRoom(() => missions?.setState({ missions: held }));
    restoreTradeCampaign(before.id, saveBefore, () =>
      store.setState({ campaign: before }),
    );
    return { applied: false, reason: `Nothing was signed: ${STORAGE_FULL}.` };
  }
  if (entry) logAction(entry);
  return result;
}

/**
 * Decline a contract-market offer: its id is recorded so the Contract Market
 * page hides it, and the offer stays in the list. A co-op campaign answers once
 * that is saved.
 */
export function declineContractOffer(
  contractId: string,
): MaybePromise<ICommandActionResult> {
  let result: ICommandActionResult = {
    applied: false,
    reason: 'No campaign loaded',
  };

  const saving = applyCampaignMutation((campaign) => {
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

  return onceSaved(saving, result);
}
