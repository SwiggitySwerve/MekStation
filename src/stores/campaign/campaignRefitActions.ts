/**
 * Campaign Refit Actions — commit a refit order from the mech bay
 *
 * The refit launch flow (CP3 — `add-campaign-refit-and-prestige`, design
 * D6) commits a refit order: `commitRefitOrder` creates a `proposed`
 * `IRefitOrder` for an owned unit and, on construction-validation pass,
 * advances it to `in-progress` (design D4). The order is appended to
 * `campaign.refitOrders` and the campaign is marked dirty so the
 * persistence store auto-saves.
 *
 * Mirrors `campaignCommandActions` — campaign mutation through the live
 * store, dirty-mark for the debounced auto-save, graceful failure. The parts
 * an order buys go onto the campaign's shopping list (`refitDelivery.ts`).
 *
 * @module stores/campaign/campaignRefitActions
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRefitOrder, ISavedRefitDesign } from '@/types/campaign/Refit';
import type { UnitState } from '@/unit-editor/unitState';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { normalizeShoppingList } from '@/lib/campaign/acquisition/shoppingList';
import { wreckClaimRefusal } from '@/lib/campaign/contracts/battleLossCompensation';
import { planetaryCostShare } from '@/lib/campaign/planetaryCostReductions';
import { refitDifficulty, refitTarget } from '@/lib/campaign/refit/refitCheck';
import { refitCostsQuality } from '@/lib/campaign/refit/refitClass';
import { refitDesignParts } from '@/lib/campaign/refit/refitDamagedParts';
import {
  barredParts,
  refitRequests,
  releaseRefitRequests,
  setAsideForRefit,
  sparesOnTheWay,
} from '@/lib/campaign/refit/refitDelivery';
import { refitPartsCost } from '@/lib/campaign/refit/refitParts';
import {
  advanceRefitOrder,
  cancelRefitOrder,
  createRefitOrder,
  getOpenRefitOrders,
  hasRefitWorkStarted,
  refitPartLimits,
} from '@/lib/campaign/refit/refitPipeline';
import {
  refitSupply,
  returnToStores,
  takeFromStores,
  type IRefitSupply,
} from '@/lib/campaign/refit/refitStores';
import { freeRefitTechnician } from '@/lib/campaign/refit/refitTechnicians';
import { NO_REFIT_WORK, type IRefitWork } from '@/lib/campaign/refit/refitWork';
import {
  orderPriceRefusal,
  payForOrder,
  refundOrder,
} from '@/lib/campaign/repair/orderPayment';
import { refitPrice } from '@/lib/campaign/repair/supplyPrice';
import { loadStarMap } from '@/lib/starmap/starMap';
import { TransactionType } from '@/types/campaign/enums/TransactionType';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import { saveTrade } from './saveTrade';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
// Importing the campaign-store module registers the store accessor as a
// side effect (same pattern as campaignCommandActions).
import './useCampaignStore';

// =============================================================================
// Result Type
// =============================================================================

/**
 * Result of committing a refit order.
 */
export interface ICommitRefitResult {
  /** True when a refit order was created and appended to the campaign. */
  readonly applied: boolean;
  /** Human-readable failure reason when `applied` is false. */
  readonly reason?: string;
  /** The created refit order (whatever status it settled at). */
  readonly order?: IRefitOrder;
  /** Construction-validation errors when the order stayed `proposed`. */
  readonly validationErrors?: readonly string[];
}

// =============================================================================
// Commit
// =============================================================================

/**
 * Parameters for committing a refit order.
 */
export interface ICommitRefitParams {
  /** Bind editor actions to the campaign they were opened for. */
  readonly campaignId?: string;
  /** The owned campaign unit being refit. */
  readonly unitId: string;
  /** The desired target configuration. */
  readonly targetConfiguration: MechBuildConfig;
  /** What it takes to turn the unit into its target (`refitWork.ts`). */
  readonly work: IRefitWork;
  /**
   * Save the complete target design to the library. Called once the order is
   * admitted and its target is valid; a rejection leaves no order behind.
   */
  readonly saveDesign: () => Promise<ISavedRefitDesign>;
  /** The design in the editor, read when only published refits are allowed. */
  readonly design?: UnitState;
}

/** What a refit takes from this campaign's stores, and what the rest costs. */
function supplyRefit(campaign: ICampaign, work: IRefitWork) {
  const list = normalizeShoppingList(
    campaign.shoppingList,
    campaign.currentDate,
    campaign.partsInventory,
  );
  const { toBuy, fromStores, onTheWay, leftOver } = refitSupply(
    work.parts,
    campaign.partsInventory,
    sparesOnTheWay(list),
  );
  const estimatedCost = refitPartsCost(campaign.options, {
    ...work,
    parts: toBuy,
  });
  const price = refitPrice(
    campaign.options,
    estimatedCost,
    planetaryCostShare(campaign, 'refit'),
  );
  // The part limits are about buying: a system from stores is not asked about.
  const has = (parts: IRefitWork['parts'], id: string) =>
    parts.some(({ partId }) =>
      id === 'structure'
        ? partId.startsWith('internal-structure-')
        : partId === id,
    );
  const systems = work.systems.filter(
    ({ partId }) => !has(work.parts, partId) || has(toBuy, partId),
  );
  const limits = refitPartLimits(campaign, toBuy, systems);
  return {
    toBuy,
    fromStores,
    onTheWay,
    leftOver,
    list,
    estimatedCost,
    price,
    limits,
    refusal:
      limits.length > 0
        ? `This refit needs parts the campaign cannot buy. ${limits.join(' ')}`
        : orderPriceRefusal(campaign, price),
  };
}

/** Whether the open campaign's refit price depends on the planet it is on. */
export function refitNeedsStarMap(): boolean {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  return campaign?.options.usePlanetaryCostReductions === true;
}

/** What the open campaign pays for a refit, and why it cannot if it cannot. */
export function quoteRefit(
  work: IRefitWork,
  unitId?: string,
): {
  readonly price: number;
  readonly fromStores: IRefitSupply['fromStores'];
  /** Spares already ordered that it takes when they arrive. */
  readonly onTheWay: IRefitSupply['onTheWay'];
  /** What it orders; work waits until all of it has arrived. */
  readonly toBuy: IRefitSupply['toBuy'];
  /** What it buys too much; that goes into stores with the finished refit. */
  readonly leftOver: IRefitSupply['leftOver'];
  /** Those of them that are never found, by name. */
  readonly barred: readonly string[];
  /** What it may not buy, one sentence a part; part of `refusal`. */
  readonly limits: readonly string[];
  readonly refusal?: string;
  /** What the technician must roll at the end; absent when nothing is rolled. */
  readonly target?: number;
} | null {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  if (!campaign) return null;
  const difficulty = work.refitClass && refitDifficulty(work.refitClass);
  const supply = supplyRefit(campaign, work);
  return {
    ...supply,
    barred: barredParts(campaign, supply.toBuy),
    ...(unitId !== undefined &&
      difficulty !== undefined && {
        target: refitTarget(
          campaign,
          freeRefitTechnician(
            campaign.refitOrders ?? [],
            useCampaignRosterStore.getState().pilots,
          ),
          unitId,
          difficulty,
        ),
      }),
  };
}

function hasOpenRefit(campaign: ICampaign, unitId: string): boolean {
  return getOpenRefitOrders(campaign.refitOrders ?? []).some(
    (order) => order.unitId === unitId,
  );
}

/**
 * Commit a refit order for an owned campaign unit.
 *
 * Creates a `proposed` `IRefitOrder` (with a fixed cost / hours estimate),
 * then attempts to advance it to `in-progress` — which is gated on the
 * target configuration passing construction validation (design D4). On a
 * validation failure the order is still persisted, in `proposed` status,
 * carrying the validation errors so the player can correct the target. A
 * valid order records the saved design the unit will become and is paid for
 * in the same change; one the campaign cannot pay for, or that must buy a part
 * the campaign may not order, is refused. It is saved on its own (`saveTrade`):
 * an order the server refuses is taken back before any day can work on it, when
 * cancelling would return nothing.
 *
 * @param params - the refit parameters
 * @returns the commit result
 */
export async function commitRefitOrder(
  params: ICommitRefitParams,
): Promise<ICommitRefitResult> {
  const store = getCampaignStoreForRoster();
  if (!store) {
    return { applied: false, reason: 'No campaign loaded' };
  }
  // A planet's cost reduction is read from the star map.
  if (refitNeedsStarMap()) await loadStarMap();
  const campaign = store.getState().campaign as ICampaign | null;
  if (!campaign) {
    return { applied: false, reason: 'No campaign loaded' };
  }
  if (params.campaignId && campaign.id !== params.campaignId) {
    return {
      applied: false,
      reason: 'The editor belongs to another campaign.',
    };
  }
  if (campaign.coopSession?.mode === 'guest') {
    return { applied: false, reason: 'Only the host can create refit orders.' };
  }
  if (
    ![...campaign.forces.values()].some((force) =>
      force.unitIds.includes(params.unitId),
    )
  ) {
    return {
      applied: false,
      reason: 'This unit does not belong to the campaign.',
    };
  }
  if (hasOpenRefit(campaign, params.unitId)) {
    return {
      applied: false,
      reason: 'This unit already has an open refit order.',
    };
  }

  const claimed = wreckClaimRefusal(campaign, params.unitId);
  if (claimed) return { applied: false, reason: claimed };

  const { refitClass, hours, toStores } = params.work;
  if (!refitClass) return { applied: false, reason: NO_REFIT_WORK };

  const proposed = createRefitOrder({
    id: `refit-${params.unitId}-${Date.now()}`,
    unitId: params.unitId,
    targetConfiguration: params.targetConfiguration,
    refitClass,
    estimatedCost: supplyRefit(campaign, params.work).estimatedCost,
    estimatedHours: hours,
    createdAt: campaign.currentDate.toISOString(),
  });

  // Gate the proposed → in-progress advance on construction validation.
  const advance = advanceRefitOrder(proposed);
  let targetDesign: IRefitOrder['targetDesign'];
  if (advance.advanced) {
    const refused = supplyRefit(campaign, params.work).refusal;
    if (refused) return { applied: false, reason: refused };
    if (campaign.options.publishedRefitsOnly) {
      // Loaded on demand: it reads units, which brings the equipment catalog.
      const { loadPublishedDesigns, publishedRefitRefusal } =
        await import('@/lib/campaign/refit/publishedRefit');
      const unpublished = publishedRefitRefusal(
        params.design,
        params.design ? await loadPublishedDesigns(params.design) : [],
      );
      if (unpublished) return { applied: false, reason: unpublished };
    }
    // Loaded before the save, so a failed load leaves no saved design behind.
    const { resolveUnitConstruction } =
      await import('@/lib/campaign/maxState/unitMaxStateResolver');
    const design = await params.saveDesign();
    const construction = await resolveUnitConstruction({
      unitId: params.unitId,
      unitRef: design.unitRef,
      unitSource: 'custom',
      sourceVersion: design.sourceVersion,
    });
    if (!construction) {
      return {
        applied: false,
        reason: `${design.chassis} ${design.variant} cannot be used in battle, so no refit was ordered.`,
      };
    }
    const unit = useCampaignRosterStore
      .getState()
      .units.find(({ unitId }) => unitId === params.unitId);
    const before = unit && (await resolveUnitConstruction(unit));
    const parts = refitDesignParts(construction.design, before?.design);
    targetDesign = {
      ...design,
      limits: construction.limits,
      ...(parts && { parts }),
    };
  }

  const place = async (): Promise<ICommitRefitResult> => {
    // Saving the design took time; the campaign may have moved on.
    const latest = store.getState().campaign;
    if (latest?.id !== campaign.id || hasOpenRefit(latest, params.unitId)) {
      return { applied: false, reason: 'Refit order was not saved.' };
    }
    let finalOrder = advance.order;
    let changes: Partial<
      Pick<ICampaign, 'finances' | 'partsInventory' | 'shoppingList'>
    > = {};
    if (targetDesign) {
      const {
        price,
        estimatedCost,
        fromStores,
        onTheWay,
        leftOver,
        toBuy,
        list,
        refusal,
      } = supplyRefit(latest, params.work);
      if (refusal) return { applied: false, reason: refusal };
      const { inventory, lots } = takeFromStores(
        latest.partsInventory,
        fromStores,
      );
      finalOrder = {
        ...finalOrder,
        estimatedCost,
        ...(price > 0 ? { price } : {}),
        ...(lots.length > 0 ? { storedParts: lots } : {}),
        ...(toStores.length + leftOver.length > 0
          ? { toStores: [...toStores, ...leftOver] }
          : {}),
        ...(refitCostsQuality(refitClass) && { costsQuality: true }),
        difficulty: refitDifficulty(refitClass),
        technicianId:
          freeRefitTechnician(
            latest.refitOrders ?? [],
            useCampaignRosterStore.getState().pilots,
          )?.pilotId ?? null,
        targetDesign,
      };
      const ordered = refitRequests(latest, finalOrder.id, toBuy);
      const underway = setAsideForRefit(
        list ?? { items: [] },
        takeFromStores(sparesOnTheWay(list), onTheWay).lots,
        finalOrder.id,
        latest.currentDate,
      );
      changes = {
        ...(lots.length > 0 ? { partsInventory: inventory } : {}),
        ...(ordered.length + onTheWay.length > 0
          ? { shoppingList: { items: [...underway.items, ...ordered] } }
          : {}),
        finances: payForOrder(latest, {
          orderId: finalOrder.id,
          price,
          type: TransactionType.Repair,
          description: `Refit to ${targetDesign.chassis} ${targetDesign.variant}`,
        }),
      };
    }

    const nextOrders: readonly IRefitOrder[] = [
      ...(latest.refitOrders ?? []),
      finalOrder,
    ];
    await store
      .getState()
      .updateCampaign({ refitOrders: nextOrders, ...changes });
    const current = store.getState().campaign;
    if (
      current?.id !== campaign.id ||
      !current.refitOrders?.some(
        (order) =>
          order.id === finalOrder.id && order.status === finalOrder.status,
      )
    ) {
      return { applied: false, reason: 'Refit order was not saved.' };
    }
    useCampaignPersistenceStore.getState().markDirty();

    return {
      applied: true,
      order: finalOrder,
      validationErrors: advance.advanced ? undefined : advance.errors,
    };
  };
  // A co-op change is saved, or taken back, as it is made.
  return campaign.coopSession ? place() : saveTrade(place);
}

/** Cancel one order, retaining terminal history and the original configuration. */
export async function cancelCampaignRefitOrder(
  campaignId: string,
  orderId: string,
): Promise<ICommitRefitResult> {
  const store = getCampaignStoreForRoster();
  const campaign = store?.getState().campaign;
  if (!store || !campaign || campaign.id !== campaignId) {
    return { applied: false, reason: 'The campaign is no longer loaded.' };
  }
  if (campaign.coopSession?.mode === 'guest') {
    return { applied: false, reason: 'Only the host can cancel refit orders.' };
  }
  const orders = campaign.refitOrders ?? [];
  const order = orders.find((candidate) => candidate.id === orderId);
  if (!order)
    return { applied: false, reason: 'The refit order was not found.' };
  const cancelled = cancelRefitOrder(order);
  if (cancelled === order) {
    return {
      applied: false,
      reason: 'This refit order is already closed.',
      order,
    };
  }
  const stores =
    order.storedParts && !hasRefitWorkStarted(order)
      ? returnToStores(campaign.partsInventory, order.storedParts)
      : campaign.partsInventory;
  await store.getState().updateCampaign({
    refitOrders: orders.map((candidate) =>
      candidate === order ? cancelled : candidate,
    ),
    partsInventory: stores,
    // The refunded price paid for its ordered parts, so their orders go too.
    ...(campaign.shoppingList && !hasRefitWorkStarted(order)
      ? releaseRefitRequests(
          campaign.shoppingList,
          stores,
          orderId,
          campaign.currentDate,
        )
      : {}),
    // Parts are fitted as work goes on, so only an unstarted refit is refunded.
    finances: refundOrder(campaign, {
      orderId,
      price: hasRefitWorkStarted(order) ? 0 : (order.price ?? 0),
      description: 'Cancelled a refit before work started',
    }),
  });
  const current = store.getState().campaign;
  if (
    current?.id !== campaignId ||
    current.refitOrders?.find((candidate) => candidate.id === orderId)
      ?.status !== 'cancelled'
  ) {
    return { applied: false, reason: 'Refit cancellation was not saved.' };
  }
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true, order: cancelled };
}
