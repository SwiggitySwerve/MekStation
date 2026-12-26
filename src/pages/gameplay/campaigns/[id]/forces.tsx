/**
 * Campaign Forces Page (TO&E)
 * Table of Organization and Equipment - manage force hierarchy.
 */
import { EmptyState } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { AddForce } from '@/pages-modules/gameplay/campaigns/AddForce';
import {
  CampaignPageFrame,
  renderCampaignPageGateForShell,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { ForceTree } from '@/pages-modules/gameplay/campaigns/ForceTree';
import { useGuestForces } from '@/pages-modules/gameplay/campaigns/useGuestForces';

export default function ForcesPage(): React.ReactElement {
  const shell = useCampaignPageShell('Forces');
  const { campaign, breadcrumbs } = shell;
  useGuestForces(campaign);

  if (!campaign) {
    return renderCampaignPageGateForShell(shell, {
      title: 'Forces',
      subtitle: 'Loading forces...',
    });
  }

  // Get root force
  const rootForce = campaign.forces.get(campaign.rootForceId);

  return (
    <CampaignPageFrame
      campaign={campaign}
      title="Forces"
      subtitle={campaign.name}
      currentPage="forces"
      breadcrumbs={breadcrumbs}
      coopRouteId="forces"
    >
      {!rootForce ? (
        <EmptyState
          icon={
            <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
              <AppIcon
                name="force"
                size="feature"
                className="text-text-theme-muted"
              />
            </div>
          }
          title="No Force Structure"
          message="This campaign has no force organization defined."
        />
      ) : (
        <ForceTree campaign={campaign} root={rootForce} />
      )}
      {rootForce && <AddForce campaign={campaign} />}
    </CampaignPageFrame>
  );
}
