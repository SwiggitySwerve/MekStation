/**
 * Hiring, ordering a part or a refit, and cancelling a part's order, each in a
 * save of its own. The server judges a trade by the record it stores, and
 * refuses a whole save for one trade in it.
 */
import type { ICommandActionResult } from './campaignCommandActions';

import { logAction } from './campaignActionLog';
import { hireCandidate } from './campaignCommandActions';
import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { saveBeforeTrade } from './saveBeforeTrade';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/**
 * Make `trade` and save it. A trade the save refuses is taken back, unless the
 * campaign has changed again meanwhile. So is one the browser storage has no
 * room for: its write throws with the trade already in the store. A campaign
 * that is only in this browser has no save, so its trades just happen.
 */
export async function saveTrade<R extends ICommandActionResult>(
  trade: () => R | Promise<R>,
): Promise<R | ICommandActionResult> {
  const { legacyUnadopted } = useCampaignPersistenceStore.getState();
  const unsaved = legacyUnadopted ? null : await saveBeforeTrade();
  if (unsaved) return { applied: false, reason: unsaved };
  const store = getCampaignStore();
  const { campaign: before } = store.getState();
  const { pilots: pilotsBefore } = useCampaignRosterStore.getState();
  let result: R;
  try {
    result = await trade();
  } catch (error) {
    try {
      store.setState({ campaign: before });
    } catch {
      // Not even that write fits: the store has the campaign back, and the
      // browser still holds the one from before the trade.
    }
    return {
      applied: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  if (!result.applied || !before || legacyUnadopted) return result;

  const { campaign: traded } = store.getState();
  const { pilots } = useCampaignRosterStore.getState();
  const saved = await useCampaignPersistenceStore.getState().saveCampaign();
  if (saved.status === 'saved') return result;

  if (store.getState().campaign === traded) {
    store.setState({ campaign: before });
    const roster = useCampaignRosterStore.getState();
    if (roster.pilots === pilots)
      roster.replacePilotsForCampaign(before.id, pilotsBefore);
  }
  return {
    applied: false,
    reason:
      saved.status === 'error'
        ? saved.errorMessage
        : 'The save was refused. Reload the page and look again.',
  };
}

/**
 * Hire from the market. The hire is logged, and the recruit gets a pilot
 * record, once it is saved.
 */
export async function hireFromMarket(
  offerId: string,
): Promise<ICommandActionResult> {
  const entries: Parameters<typeof logAction>[0][] = [];
  const result = await saveTrade(() =>
    hireCandidate(offerId, (entry) => entries.push(entry)),
  );
  if (result.applied) {
    entries.forEach(logAction);
    // A mission launch tries again if it fails.
    void syncCampaignPilotRecords();
  }
  return result;
}
