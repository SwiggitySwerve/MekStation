import type { StoreApi } from 'zustand';

import type { CampaignSaveState } from './campaignSaveState';

/** The part of the campaign save store that app-wide code may read. */
export type CampaignSaveSource = Pick<
  StoreApi<{ readonly dirty: boolean; readonly saveState: CampaignSaveState }>,
  'getState' | 'subscribe'
>;

let source: CampaignSaveSource | null = null;

/** Called once by `useCampaignPersistenceStore` when its module loads. */
export function registerCampaignSaveSource(store: CampaignSaveSource): void {
  source = store;
}

/**
 * The campaign save store, or null when no page of this document has loaded it,
 * in which case nothing in this document can be unsaved. Pages without a
 * campaign use this so they do not download the campaign code to ask.
 */
export function campaignSaveSource(): CampaignSaveSource | null {
  return source;
}
