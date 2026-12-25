import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { HomeFactionSelect } from '@/components/campaign/HomeFactionSelect';
import { Button } from '@/components/ui';
import { homeFaction } from '@/lib/campaign/homeFaction';
import { servesFaction } from '@/types/campaign/CampaignType';

interface HomeFactionPanelProps {
  readonly campaign: ICampaign;
  readonly locked: boolean;
  readonly onSet: (faction: string) => void;
}

/** Names the House or Clan of a campaign that was made without one. */
export function HomeFactionPanel({
  campaign,
  locked,
  onSet,
}: HomeFactionPanelProps): React.ReactElement | null {
  const [faction, setFaction] = useState('');
  if (
    !servesFaction(campaign.campaignType) ||
    homeFaction(campaign) !== undefined
  )
    return null;
  return (
    <CampaignPanel title="Name Your Faction" className="mb-6">
      <div className="max-w-sm space-y-3">
        <HomeFactionSelect
          campaignType={campaign.campaignType}
          date={campaign.currentDate}
          value={faction}
          disabled={locked}
          onChange={setFaction}
        />
        {faction !== '' && !locked && (
          <Button onClick={() => onSet(faction)}>Set Faction</Button>
        )}
      </div>
    </CampaignPanel>
  );
}
