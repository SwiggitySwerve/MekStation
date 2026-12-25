/**
 * Campaign construction-maxima population.
 *
 * `ICampaign.unitMaxStates` is the full-health reference the repair-queue
 * builder, the maintenance cap, and the roster card's damage bar all diff
 * against. Before `R9.roster-damage` nothing in production ever wrote it,
 * so every consumer was permanently exercising its own "absent → skip"
 * branch. This module is the one writer: it resolves the missing entries
 * through the canonical/custom source authority and merges them in.
 *
 * Called at the two points a roster unit can appear without an entry:
 * when a unit joins the roster (campaign creation) and when an existing
 * campaign is loaded from the server. Reuse verified limits and recheck
 * custom limits whose origin was never recorded.
 *
 * A campaign whose roster the server already stores reads each unit's
 * assigned design copy (task 1.2.2), so library and catalog changes cannot
 * move its limits. The creation wizard resolves before that row exists and
 * keeps the exact-version path.
 */

import type { IMaxStateRosterUnit } from '@/lib/campaign/maxState/unitMaxStateResolver';
import type { ICampaign } from '@/types/campaign/Campaign';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { lacksMechCrew } from '@/lib/campaign/personnel/knownMechCrews';

import {
  getCampaignStoreForRoster,
  installProjectedServerCampaign,
} from './campaignStoreAccessor';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * The staged form, for a caller that installs the campaign itself: the
 * maxima `existing` would hold once the missing entries resolve, without
 * touching any store or saving. A caller that must not write when it has
 * gone stale (the guarded saved-record refresh) checks after this await
 * and adopts the result with the record, so no `updateCampaign` or PUT
 * runs on its behalf.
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
 * remembered (`knownMechCrews`); the campaign stays as it is.
 */
export async function readMechCrews(unitIds: readonly string[]): Promise<void> {
  const campaign = getCampaignStoreForRoster()?.getState().campaign;
  if (!campaign) return;
  const { units } = useCampaignRosterStore.getState();
  await prepareCampaignUnitMaxStates(
    units.filter(
      ({ unitId }) =>
        unitIds.includes(unitId) &&
        lacksMechCrew(campaign.unitMaxStates?.[unitId]),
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
