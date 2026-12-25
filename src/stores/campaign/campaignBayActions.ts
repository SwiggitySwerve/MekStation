/**
 * Campaign Bay Actions
 *
 * The three small value-bearing mutations the post-battle bay UI (CP2a —
 * `add-campaign-bay-ui`) performs over existing campaign state:
 *
 *  1. `reorderRepairTicketPriority` — writes a `priority` ordinal onto the
 *     campaign's `repairQueue` tickets (design D3).
 *  2. `setSalvageItemStatus` — flips a salvage candidate's `status`
 *     (`pending → accepted | declined`) on the campaign's
 *     `salvageAllocations` mercenary award (design D5).
 *
 * Ordinary decisions update campaign state and mark it dirty. Whole-unit
 * acceptance additionally prepares recovery and awaits the owning campaign's
 * roster/force commit and acknowledged persistence result.
 *
 * These actions do NOT add business logic — the repair / salvage engines
 * compute ticket content and recovered value; this module only records the
 * player's work-order and accept/decline decisions.
 *
 * @module stores/campaign/campaignBayActions
 */

import type { IInventoryProjectionSources } from '@/lib/campaign/inventory/projectCampaignInventory';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { SalvageStatus } from '@/types/campaign/Salvage';

import { projectCampaignInventory } from '@/lib/campaign/inventory/projectCampaignInventory';
import { partIdFor } from '@/lib/campaign/partIdentity';
import { addInventoryItem } from '@/lib/campaign/partsInventory';
import {
  isSalvageUnitEnrolled,
  salvageAcceptanceStatus,
  salvageBayEntries,
  salvageLotId,
  type ISalvageBayEntry,
} from '@/lib/campaign/salvage/salvageAcceptance';
import { declineIsFinal } from '@/lib/campaign/salvage/salvageRepayment';

import type { MaybePromise } from './useCampaignStore.types';

import { getCampaignStoreForRoster } from './campaignStoreAccessor';
import {
  enrollSalvageUnit,
  type ISalvageEnrollmentResult,
} from './salvageUnitEnrollment';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
// Importing the campaign-store module registers the store accessor as a
// side effect (`registerCampaignStoreAccessor` runs at module load), so
// `getCampaignStoreForRoster()` resolves without this module calling the
// `useCampaignStore` accessor (which the React-hooks lint rule forbids
// outside a component).
import './useCampaignStore';

// =============================================================================
// Campaign Mutation Surface
// =============================================================================

/** Campaign narrowed to the repair-queue / salvage write surface. */
type ICampaignWithBays = ICampaign & IInventoryProjectionSources;

/**
 * Apply a campaign mutation through the live campaign store and mark the
 * campaign dirty so the persistence store's debounced auto-save fires
 * (design D6). Shared by every bay action.
 *
 * @param mutate - pure transform producing the next campaign extension fields
 */
function applyCampaignMutation(
  mutate: (campaign: ICampaignWithBays) => Partial<ICampaign>,
): void {
  const store = getCampaignStoreForRoster();
  if (!store) return;
  const campaign = store.getState().campaign as ICampaignWithBays | null;
  if (!campaign) return;

  const updates = mutate(campaign);
  // Merge the mutation onto the campaign so the inventory re-projection
  // below sees the new `repairQueue` / `salvageAllocations` state.
  const mutated = { ...campaign, ...updates } as ICampaignWithBays;

  // The frozen `ICampaignInventory` is a derived projection — it is
  // normally recomputed by the day-advancement `inventoryProjectionProcessor`.
  // A bay mutation between days must re-project so the bay surfaces and the
  // running salvage-value total reflect the change immediately rather than
  // waiting for the next day (design D5 — the total is a pure projection).
  const rosterPilots = useCampaignRosterStore.getState().pilots;
  const inventory = projectCampaignInventory(
    mutated,
    rosterPilots,
    new Date().toISOString(),
  );

  store.getState().updateCampaign({
    ...updates,
    campaignInventory: inventory,
  } as Partial<ICampaign>);
  // Route through the persistence store so the debounced auto-save picks
  // up the change (design D6). No direct server write.
  useCampaignPersistenceStore.getState().markDirty();
}

// =============================================================================
// Repair Bay — Priority Reorder
// =============================================================================

/**
 * Result of a priority-reorder request.
 */
export interface IReorderResult {
  /** True when the reorder was applied (campaign loaded, ticket found). */
  readonly applied: boolean;
}

/**
 * Reorder the repair queue by writing fresh `priority` ordinals.
 *
 * The caller supplies the desired ticket-id order (the post-drag order
 * of one unit's group, or the whole queue). Each id in `orderedTicketIds`
 * receives an ascending ordinal (0, 1, 2, …) on its `IRepairTicket`;
 * tickets not named keep their existing `priority`. Ticket content is
 * untouched — only work order changes (design D3).
 *
 * Marks the campaign dirty so the persistence store auto-saves
 * (design D6 — the reorder mutates the live `ICampaign`).
 *
 * @param orderedTicketIds - ticket ids in their new work order
 */
export function reorderRepairTicketPriority(
  orderedTicketIds: readonly string[],
): IReorderResult {
  let applied = false;

  applyCampaignMutation((campaign) => {
    const queue = campaign.repairQueue ?? [];
    // Map ticket id → its new ordinal. Tickets absent from the request
    // keep whatever priority they already carried.
    const ordinalById = new Map<string, number>();
    orderedTicketIds.forEach((ticketId, index) => {
      ordinalById.set(ticketId, index);
    });

    const nextQueue: IRepairTicket[] = queue.map((ticket) => {
      const ordinal = ordinalById.get(ticket.ticketId);
      if (ordinal === undefined) return ticket;
      applied = true;
      return { ...ticket, priority: ordinal };
    });

    return { repairQueue: nextQueue } as Partial<ICampaign>;
  });

  return { applied };
}

// =============================================================================
// Salvage Bay — Accept / Decline
// =============================================================================

/**
 * The frozen-schema status a salvage item can be moved to by the UI.
 * (`pending` is the engine's initial state; the player only sets the
 * two terminal decisions.)
 */
export type SalvageDecision = 'accepted' | 'declined';

/**
 * Result of a salvage accept/decline request.
 */
export type ISalvageDecisionResult = ISalvageEnrollmentResult;

/**
 * Map the bay UI's `accepted | declined` decision onto the engine's
 * `ISalvageCandidate.status` vocabulary. An accepted unit stays `awarded`,
 * since the bay derives its acceptance from enrollment; an accepted part has
 * no such evidence once a repair uses it, so it is recorded as `accepted`.
 */
function decisionToCandidateStatus(
  decision: SalvageDecision,
  source: ISalvageBayEntry['candidate']['source'],
): SalvageStatus {
  if (decision === 'declined') return 'declined';
  return source === 'part' ? 'accepted' : 'awarded';
}

function salvageInventoryItem(entry: ISalvageBayEntry): IPartsInventoryItem {
  const { candidate } = entry;
  return {
    inventoryId: salvageLotId(entry),
    partId: partIdFor(candidate.designation),
    partName: candidate.designation,
    quantity: 1,
    source: 'salvage',
    acquiredAt: new Date().toISOString(),
    unitId: candidate.unitId,
    ...(candidate.unitTonnage !== undefined && {
      unitTonnage: candidate.unitTonnage,
    }),
    location: candidate.location,
  };
}

const pendingSalvageDecisions = new Map<
  string,
  Promise<ISalvageDecisionResult>
>();

/**
 * Record the player's accept/decline decision on a salvage candidate.
 *
 * Finds the candidate by the bay item id (`salvageBayEntries`) and flips its
 * `status`. The salvage *computation*
 * (recovered value, disposition) is untouched — this only records the
 * player's decision on already-computed candidates (design D5).
 *
 * Marks the campaign dirty so the persistence store auto-saves (design D6).
 *
 * @param partId - the salvage item id (`ISalvageBayItem.partId`)
 * @param decision - `accepted` or `declined`
 */
export function setSalvageItemStatus(
  partId: string,
  decision: SalvageDecision,
): MaybePromise<ISalvageDecisionResult> {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  if (!campaign) return { applied: false, reason: 'No campaign is loaded.' };
  if (campaign.coopSession?.mode === 'guest')
    return {
      applied: false,
      reason: 'Only the campaign host may decide salvage.',
    };
  const matches = salvageBayEntries(campaign.salvageAllocations).filter(
    (entry) => entry.itemId === partId,
  );
  if (matches.length !== 1)
    return {
      applied: false,
      reason: 'The salvage identity is missing or ambiguous.',
    };
  const entry = matches[0];
  const { candidate, allocationId } = entry;
  // A stored part may already be in a repair, so its decision is final.
  if (
    candidate.source === 'part' &&
    salvageAcceptanceStatus(campaign, entry) === 'accepted'
  )
    return { applied: false, reason: 'This part is already in stores.' };
  if (
    decision === 'accepted' &&
    candidate.status === 'declined' &&
    declineIsFinal(campaign, campaign.salvageAllocations![allocationId])
  )
    return {
      applied: false,
      reason: 'The contract has ended, so declined salvage stays declined.',
    };
  const nextStatus = decisionToCandidateStatus(decision, candidate.source);
  const key = `${campaign.id}\0${partId}`;
  const pending = pendingSalvageDecisions.get(key);
  // K5: decline cannot undo custody or report an in-flight accept as a decline.
  if (decision === 'declined') {
    if (pending)
      return { applied: false, reason: 'Salvage acceptance is still saving.' };
    if (
      isSalvageUnitEnrolled(
        campaign,
        candidate,
        useCampaignRosterStore.getState(),
      )
    )
      return { applied: false, reason: 'Enrolled salvage cannot be declined.' };
  }
  if (pending) return pending;

  const mutate = (campaign: ICampaignWithBays): Partial<ICampaign> => {
    const allocation = campaign.salvageAllocations![allocationId];
    return {
      salvageAllocations: {
        ...campaign.salvageAllocations,
        [allocationId]: {
          ...allocation,
          mercenaryAward: {
            ...allocation.mercenaryAward,
            candidates: allocation.mercenaryAward.candidates.map((other) =>
              other === candidate ? { ...other, status: nextStatus } : other,
            ),
          },
        },
      },
      partsInventory:
        nextStatus === 'accepted'
          ? addInventoryItem(
              campaign.partsInventory,
              salvageInventoryItem(entry),
            )
          : (campaign.partsInventory ?? []),
    };
  };

  if (decision === 'accepted' && candidate.source === 'unit') {
    const updates = mutate(campaign);
    const campaignInventory = projectCampaignInventory(
      { ...campaign, ...updates },
      useCampaignRosterStore.getState().pilots,
      new Date().toISOString(),
    );
    const result = enrollSalvageUnit(campaign, candidate, {
      ...updates,
      campaignInventory,
    } as Partial<ICampaign>).finally(() => pendingSalvageDecisions.delete(key));
    pendingSalvageDecisions.set(key, result);
    return result;
  }
  applyCampaignMutation(mutate);

  return { applied: true };
}
