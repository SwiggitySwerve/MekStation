/** The bare campaign the search estimate suites price against. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';

export const campaign = (options: object): ICampaign =>
  ({
    currentDate: new Date('3025-06-15T00:00:00Z'),
    campaignType: CampaignType.MERCENARY,
    options: {
      ...createDefaultCampaignOptions(),
      useAcquisitionSystem: true,
      ...options,
    },
  }) as unknown as ICampaign;
