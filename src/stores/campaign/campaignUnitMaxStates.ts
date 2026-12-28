/**
 * The one writer of `ICampaign.unitMaxStates`, run when a unit joins the roster
 * and when a campaign is loaded from the server. A campaign whose roster the
 * server stores reads each unit's assigned design copy, so library and catalog
 * changes cannot move its limits.
 */

import type { IMaxStateRosterUnit } from '@/lib/campaign/maxState/unitMaxStateResolver';
import type { ICampaign } from '@/types/campaign/Campaign';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { lacksSeats } from '@/lib/campaign/personnel/knownSeats';

import {
  getCampaignStoreForRoster,
  installProjectedServerCampaign,
} from './campaignStoreAccessor';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * Returns the limits `existing` would hold once the missing entries resolve and
 * writes nothing; the caller checks for staleness after the await.
 *
 * `persistedCampaignId` names a campaign whose roster the server stores;
 * its units' limits then come from their assigned copies.
 */
export async function prepareCampaignUnitMaxStates(
  units: readonly IMaxStateRosterUnit[],
  existing: ICampaign['unitMaxStates'],
  persistedCampaignId?: string,
): Promise<ICampaign['unitMaxStates']> {
  if (units.length === 0) return existing;
  // Loaded when first needed: it brings the equipment catalog.
  const {
    matchesAssignedMaxima,
    reconcileAssignedUnitMaxStates,
    resolveMissingUnitMaxStates,
  } = await import('@/lib/campaign/maxState/unitMaxStateResolver');
  if (persistedCampaignId) {
    const changes = await reconcileAssignedUnitMaxStates(
      units,
      existing,
      (unit) => fetchAssignedDesign(persistedCampaignId, unit),
    );
    if (changes.size === 0) return existing;
    const next = { ...existing };
    for (const [unitId, limits] of changes) {
      if (limits) next[unitId] = limits;
      else delete next[unitId];
    }
    return next;
  }
  const resolved = await resolveMissingUnitMaxStates(units, existing);
  const stale = units.filter((unit) => {
    const limits = existing?.[unit.unitId];
    return limits && !matchesAssignedMaxima(unit, limits);
  });
  if (!stale.length && !Object.keys(resolved).length) return existing;
  const next = { ...existing };
  for (const unit of stale) delete next[unit.unitId];
  return { ...next, ...resolved };
}

/**
 * Read the seats of these units' 'Mechs where an older save does not name them,
 * for a page that shows the browser's copy of the campaign. They are only
 * remembered (`knownSeats`); the campaign stays as it is.
 */
export async function readSeats(unitIds: readonly string[]): Promise<void> {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  if (!campaign) return;
  const { units } = useCampaignRosterStore.getState();
  await prepareCampaignUnitMaxStates(
    units.filter(
      ({ unitId }) =>
        unitIds.includes(unitId) &&
        lacksSeats(campaign.unitMaxStates?.[unitId]),
    ),
    campaign.unitMaxStates,
    campaign.id,
  );
}

/**
 * Fill in `campaign.unitMaxStates` for roster units that have no entry.
 *
 * Resolution is async and network-backed, so the live campaign is re-read
 * afterwards: if the campaign was switched or cleared while resolving,
 * the result belongs to a campaign that is no longer loaded and is
 * discarded rather than written onto whatever replaced it.
 *
 * Pass `persistedCampaignId` only once the server stores this roster.
 */
export async function ensureCampaignUnitMaxStates(
  persistedCampaignId?: string,
): Promise<void> {
  const store = getCampaignStoreForRoster();
  const campaign = store?.getState().campaign;
  if (!store || !campaign) return;
  if (persistedCampaignId && campaign.id !== persistedCampaignId) return;

  const units = useCampaignRosterStore.getState().units;
  if (units.length === 0) return;

  const unitMaxStates = await prepareCampaignUnitMaxStates(
    units,
    campaign.unitMaxStates,
    persistedCampaignId,
  );
  if (unitMaxStates === campaign.unitMaxStates) return;

  const live = store.getState().campaign;
  if (
    !live ||
    live.id !== campaign.id ||
    live.unitMaxStates !== campaign.unitMaxStates ||
    units !== useCampaignRosterStore.getState().units
  )
    return;

  if (persistedCampaignId) {
    // Verifying the server row is part of loading, even when a failed
    // lookup means a cached limit must be withheld.
    installProjectedServerCampaign(store, { ...live, unitMaxStates });
  } else {
    store.getState().updateCampaign({ unitMaxStates });
  }
}
