import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';

/**
 * Save what is not saved yet. The server prices a trade from the record it
 * stores, so that record must be the one the player saw the price of. Returns
 * why the trade cannot go on, if the save did not go through.
 */
export async function saveBeforeTrade(): Promise<string | undefined> {
  const { dirty, saveCampaign } = useCampaignPersistenceStore.getState();
  if (!dirty) return undefined;
  const result = await saveCampaign();
  if (result.status === 'saved') return undefined;
  return result.status === 'error'
    ? result.errorMessage
    : 'The campaign could not be saved.';
}
