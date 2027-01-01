import { buildSerializedCampaign } from '@/lib/campaign/persistence';

import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from '../useCampaignStore';

/** A save that covered all edits, without a later change still waiting. */
export async function acknowledgeTradeSave() {
  const { campaign } = getCampaignStore().getState();
  if (!campaign) throw new Error('No campaign to save.');
  const { baseVersion } = useCampaignPersistenceStore.getState();
  const record = buildSerializedCampaign(campaign, 'test', baseVersion + 1);
  useCampaignPersistenceStore.setState({ dirty: false });
  return { status: 'saved', record } as const;
}
