/**
 * Inventory Projection Processor
 *
 * Attaches the frozen `ICampaignInventory` to the campaign snapshot. It runs
 * at `DayPhase.CLEANUP`, after the battle-effects processors (post-battle,
 * salvage, repair queue), so it reflects post-battle state. The projection is
 * derived: recomputed every day, never mutated on its own.
 *
 * @module lib/campaign/processors/inventoryProjectionProcessor
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignInventory } from '@/types/campaign/CampaignInventory';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { projectCampaignInventory } from '@/lib/campaign/inventory/projectCampaignInventory';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  DayPhase,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';

/**
 * Campaign field written by the inventory projection processor. Optional
 * so existing `ICampaign` consumers are unaffected.
 */
export interface IInventoryCampaignExtensions {
  /**
   * The frozen post-battle inventory aggregate. Derived
   * and recomputed each day; CP2a renders it.
   */
  readonly campaignInventory?: ICampaignInventory;
}

/** Campaign narrowed to the projection processor's write surface. */
export type ICampaignWithInventory = ICampaign & IInventoryCampaignExtensions;

/**
 * Attach a freshly-projected `ICampaignInventory` to a campaign.
 *
 * Pure given the roster-pilot list — exposed separately from the day
 * processor so tests can exercise the projection-and-attach step
 * without standing up the roster store.
 *
 * @param campaign - the post-battle campaign
 * @param rosterPilots - roster entries from `useCampaignRosterStore`
 * @param generatedAt - ISO timestamp (caller-supplied for determinism)
 */
export function attachCampaignInventory(
  campaign: ICampaign,
  rosterPilots: readonly ICampaignRosterEntry[],
  generatedAt: string,
): ICampaignWithInventory {
  const inventory = projectCampaignInventory(
    campaign,
    rosterPilots,
    generatedAt,
  );
  return {
    ...campaign,
    campaignInventory: inventory,
  };
}

/**
 * Inventory projection day processor.
 *
 * Runs in `DayPhase.CLEANUP` — strictly after the battle-effects block
 * — and attaches the projected `ICampaignInventory` to the campaign
 * snapshot. Reads roster pilot injury state from `stores.roster`
 * (the canonical personnel source, mirroring `postBattleProcessor`).
 */
export function createInventoryProjectionProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'inventory-projection',
    phase: DayPhase.CLEANUP,
    displayName: 'Post-Battle Inventory Projection',

    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      const rosterPilots = stores.roster.getState().pilots;
      const updated = attachCampaignInventory(
        campaign,
        rosterPilots,
        date.toISOString(),
      );
      return { events: [], campaign: updated };
    },
  };
}
