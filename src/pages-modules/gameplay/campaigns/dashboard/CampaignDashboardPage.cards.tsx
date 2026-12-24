import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignRow } from '@/components/campaign/CampaignRow';
import { Badge } from '@/components/ui';

import type {
  CampaignDashboardCampaign,
  CampaignMissionHistoryItem,
} from './CampaignDashboardPage.types';

import { getMissionResultBadge } from './CampaignDashboardPage.utils';

interface CampaignMissionHistoryCardProps {
  missions: CampaignMissionHistoryItem[];
}

export function CampaignMissionHistoryCard({
  missions,
}: CampaignMissionHistoryCardProps): React.ReactElement | null {
  if (missions.length === 0) {
    return null;
  }

  return (
    <CampaignPanel className="mb-6" title="Mission History">
      <div className="space-y-2">
        {missions.map((mission) => (
          <CampaignRow
            key={mission.id}
            data-testid="mission-history-item"
            title={mission.name}
            facts={`#${mission.missionNumber}`}
            actions={
              <Badge variant={getMissionResultBadge(mission.result)} size="sm">
                {mission.result === 'pending' ? 'In Progress' : mission.result}
              </Badge>
            }
          />
        ))}
      </div>
    </CampaignPanel>
  );
}

interface CampaignInformationCardProps {
  campaign: CampaignDashboardCampaign;
}

export function CampaignInformationCard({
  campaign,
}: CampaignInformationCardProps): React.ReactElement {
  return (
    <CampaignPanel title="Campaign Information">
      <CampaignFactList
        className="md:grid-cols-2"
        facts={[
          { label: 'Campaign ID', value: campaign.id },
          {
            label: 'Created',
            value: new Date(campaign.createdAt).toLocaleDateString(),
          },
          {
            label: 'Last Updated',
            value: new Date(campaign.updatedAt).toLocaleDateString(),
          },
          { label: 'Root Force', value: campaign.rootForceId },
        ]}
      />
    </CampaignPanel>
  );
}
