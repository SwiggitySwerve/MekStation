import { tradeWaiting } from './campaignTradeConfirmation';
import { tellCampaignLeft, whileOpen } from './campaignVisit';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

/**
 * Save what is not saved yet. Returns why the campaign is still unsaved, if the
 * save did not go through.
 */
export async function saveFirst(): Promise<string | undefined> {
  const { dirty, saveCampaign } = useCampaignPersistenceStore.getState();
  if (!dirty) return undefined;
  const result = await saveCampaign();
  if (result.status === 'saved') return undefined;
  return result.status === 'error'
    ? result.errorMessage
    : 'The campaign could not be saved.';
}

/**
 * Save before a trade: the server prices it from the record it stores, so that
 * record must be the one the player saw the price of. Returns why the trade
 * cannot go on, if the save did not go through or the player has opened another
 * campaign meanwhile, which the trade is not for.
 */
export async function saveBeforeTrade(): Promise<string | undefined> {
  const waiting = tradeWaiting();
  if (waiting) return waiting;
  const isOpen = whileOpen();
  const unsaved = await saveFirst();
  if (!isOpen()) return tellCampaignLeft();
  if (unsaved) return unsaved;
  // A successful response covers only the edits in that request. A later
  // edit still needs its own save before a trade can be safely undone.
  if (useCampaignPersistenceStore.getState().dirty)
    return 'The campaign changed while it was saving. Save it and try again.';
  return undefined;
}
