import { tradeWaiting } from './campaignTradeConfirmation';
import { tellCampaignLeft, whileOpen } from './campaignVisit';
import { otherEditsAtRisk } from './campaignWindowCopies';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

/**
 * Save what is not saved yet, and with `isOwed` a campaign without changes too.
 * Returns why the campaign is still unsaved, if the save did not go through.
 */
export async function saveFirst(isOwed = false): Promise<string | undefined> {
  const { dirty, saveCampaign } = useCampaignPersistenceStore.getState();
  if (!dirty && !isOwed) return undefined;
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
 * campaign meanwhile, which the trade is not for. Neither can it when another
 * window's edits cannot be kept beside it.
 */
export async function saveBeforeTrade(): Promise<string | undefined> {
  const waiting = tradeWaiting() ?? otherEditsAtRisk();
  if (waiting) return waiting;
  const isOpen = whileOpen();
  const { editSeq } = useCampaignPersistenceStore.getState();
  const unsaved = await saveFirst();
  if (!isOpen()) return tellCampaignLeft();
  if (unsaved) return unsaved;
  // Another trade can start and settle while this pre-save waits. Even a
  // clean copy then belongs to a later edit than the one the player priced.
  const saved = useCampaignPersistenceStore.getState();
  if (saved.dirty || saved.editSeq !== editSeq)
    return 'The campaign changed while it was saving. Check it and try again.';
  // Another window can have made an edit during that save.
  return otherEditsAtRisk();
}

/** The open campaign was read or saved, and that row has no roster. */
function lacksSavedRoster(): boolean {
  const { baseVersion, lastPersistedRoster } =
    useCampaignPersistenceStore.getState();
  return baseVersion > 0 && !lastPersistedRoster;
}

/**
 * Save before a co-op hire. The server adds the recruit to the campaign it has
 * stored, which then replaces the page's, and refuses one stored without a
 * roster. Returns why the hire was not sent, which says nothing about an earlier
 * one whose answer was lost.
 */
export async function saveBeforeCoopHire(): Promise<string | undefined> {
  const unsaved = await saveFirst(lacksSavedRoster());
  if (unsaved) return `The hire was not sent. ${unsaved}`;
  return lacksSavedRoster()
    ? 'The units of this campaign are only in the browser it was last played in. Open it there and hire again.'
    : undefined;
}
