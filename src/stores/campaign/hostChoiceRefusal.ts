import type { ICampaign } from '@/types/campaign/Campaign';

import { dayAdvanceRefusal } from '@/lib/campaign/dayAdvanceRefusal';

import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/** The host owns the campaign, and no choice changes a running day. */
export function hostChoiceRefusal(
  campaign: Pick<ICampaign, 'coopSession'>,
  toGuest = 'Only the host can change this.',
): string | undefined {
  if (campaign.coopSession?.mode === 'guest') return toGuest;
  return dayAdvanceRefusal(getCampaignStore().getState().dayAdvanceInFlight);
}
