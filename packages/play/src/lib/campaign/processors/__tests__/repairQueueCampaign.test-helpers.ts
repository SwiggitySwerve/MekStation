import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { Money } from '@/types/campaign/Money';

export function makeBaseCampaign(date: Date): ICampaign {
  return {
    id: 'camp-1',
    name: 'Test Campaign',
    currentDate: date,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'force-root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: date.toISOString(),
    updatedAt: date.toISOString(),
    unitCombatStates: {},
  };
}
