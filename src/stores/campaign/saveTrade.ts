/**
 * Hiring, ordering a part or a refit, and cancelling a part's order, each in a
 * save of its own. The server judges a trade by the record it stores, and
 * refuses a whole save for one trade in it.
 */
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type { ICommandActionResult } from './campaignCommandActions';

import { logAction } from './campaignActionLog';
import { hireCandidate } from './campaignCommandActions';
import { syncCampaignPilotRecords } from './campaignPilotRecords';
import { tradeWaiting } from './campaignTradeConfirmation';
import { whileOpen } from './campaignVisit';
import { isPromiseLike } from './maybePromise';
import { restoreTradeCampaign } from './restoreTradeCampaign';
import { saveBeforeTrade } from './saveBeforeTrade';
import { stageTradeCopy } from './storedCampaignCopy';
import { settleTrade } from './tradeSettlement';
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
  const unsaved = legacyUnadopted
    ? null
    : ((await saveBeforeTrade()) ?? tradeWaiting());
  if (unsaved) return { applied: false, reason: unsaved };
  const store = getCampaignStore();
  const { campaign: before } = store.getState();
  const isOpen = whileOpen();
  const saveBefore = useCampaignPersistenceStore.getState();
  const { pilots: pilotsBefore } = useCampaignRosterStore.getState();
  let result: R;
  try {
    const made =
      before && !legacyUnadopted ? stageTradeCopy(before.id, trade) : trade();
    result = isPromiseLike(made) ? await made : made;
  } catch (error) {
    if (isOpen()) writeIfRoom(() => store.setState({ campaign: before }));
    return {
      applied: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  if (!result.applied || !before || legacyUnadopted) return result;

  const { campaign: traded } = store.getState();
  const { pilots } = useCampaignRosterStore.getState();
  const saved = await settleTrade(
    before,
    saveBefore.baseVersion,
    isOpen,
    () =>
      store.getState().campaign === traded &&
      useCampaignRosterStore.getState().pilots === pilots,
    () => {
      if (store.getState().campaign !== traded) return;
      const roster = useCampaignRosterStore.getState();
      if (roster.pilots === pilots && pilots !== pilotsBefore)
        writeIfRoom(() =>
          roster.replacePilotsForCampaign(before.id, pilotsBefore),
        );
      restoreTradeCampaign(before.id, saveBefore, () =>
        store.setState({ campaign: before }),
      );
    },
  );
  return saved.status === 'saved'
    ? result
    : { applied: false, reason: saved.reason };
}

/**
 * Hire from the market. The hire is logged, and the recruit gets a pilot
 * record, once it is saved.
 */
export async function hireFromMarket(
  offerId: string,
): Promise<ICommandActionResult> {
  const entries: Parameters<typeof logAction>[0][] = [];
  const isOpen = whileOpen();
  const result = await saveTrade(() =>
    hireCandidate(offerId, (entry) => entries.push(entry)),
  );
  if (result.applied) {
    // The log is shared by all campaigns. Pilot records belong to this visit.
    entries.forEach(logAction);
    if (isOpen()) void syncCampaignPilotRecords();
  }
  return result;
}
