/**
 * Hiring, ordering and cancelling an order, each in a save of its own. The
 * server judges a trade by the record it stores, and refuses a whole save for
 * one trade in it.
 */
import type { ICommandActionResult } from './campaignCommandActions';

import { hireCandidate } from './campaignCommandActions';
import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { saveBeforeTrade } from './saveBeforeTrade';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';
import { persistCampaignRecord } from './useCampaignStore.persistence';

/**
 * Make `trade` and save it. A trade the save refuses is taken back, unless the
 * campaign has changed again meanwhile. A campaign that is only in this browser
 * has no save, so its trades just happen.
 */
export async function saveTrade(
  trade: () => ICommandActionResult,
): Promise<ICommandActionResult> {
  if (useCampaignPersistenceStore.getState().legacyUnadopted) return trade();
  const unsaved = await saveBeforeTrade();
  if (unsaved) return { applied: false, reason: unsaved };
  const store = getCampaignStore();
  const { campaign: before } = store.getState();
  const { pilots: pilotsBefore } = useCampaignRosterStore.getState();
  const result = trade();
  if (!result.applied || !before) return result;

  const { campaign: traded } = store.getState();
  const { pilots } = useCampaignRosterStore.getState();
  const saved = await useCampaignPersistenceStore.getState().saveCampaign();
  if (saved.status === 'saved') return result;

  const now = store.getState();
  if (now.campaign === traded) {
    store.setState({ campaign: before });
    const roster = useCampaignRosterStore.getState();
    if (roster.pilots === pilots)
      roster.replacePilotsForCampaign(before.id, pilotsBefore);
    persistCampaignRecord(
      before,
      now.pendingBattleOutcomes,
      now.processedBattleIds,
      now.reviewedBattleIds,
    );
  }
  return {
    applied: false,
    reason:
      saved.status === 'error'
        ? saved.errorMessage
        : 'The save was refused. Reload the page and look again.',
  };
}

/** Hire from the market. The recruit gets a pilot record once that is saved. */
export async function hireFromMarket(
  offerId: string,
): Promise<ICommandActionResult> {
  const result = await saveTrade(() => hireCandidate(offerId));
  // A mission launch tries again if it fails.
  if (result.applied) void syncCampaignPilotRecords();
  return result;
}
