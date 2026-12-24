/**
 * Campaign Missions Page
 * View and manage contracts and missions.
 */
import { useState } from 'react';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignLinkButton } from '@/components/campaign/CampaignLinkButton';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact } from '@/components/campaign/CampaignRow';
import { Badge, Button, EmptyState, PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { openBattles } from '@/lib/campaign/contracts/contractBattles';
import {
  getLoadedCampaign,
  renderPendingCampaignPage,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { ContractBattleList } from '@/pages-modules/gameplay/campaigns/ContractBattleList';
import { EndContractButton } from '@/pages-modules/gameplay/campaigns/EndContractButton';
import {
  contractProgress,
  contractSalvageShare,
  contractTermFacts,
} from '@/pages-modules/gameplay/campaigns/missionContractDisplay';
import { contractInertReason } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums';
import { IMission, IContract } from '@/types/campaign/Mission';
import { isContract } from '@/types/campaign/Mission';

// =============================================================================
// Mission Card Component
// =============================================================================

const STATUS_VARIANT: Partial<
  Record<MissionStatus, 'yellow' | 'emerald' | 'red' | 'blue'>
> = {
  [MissionStatus.ACTIVE]: 'yellow',
  [MissionStatus.SUCCESS]: 'emerald',
  [MissionStatus.FAILED]: 'red',
  [MissionStatus.BREACH]: 'red',
  [MissionStatus.PENDING]: 'blue',
};

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: MissionStatus.PENDING, label: 'Pending' },
  { id: MissionStatus.ACTIVE, label: 'Active' },
  { id: MissionStatus.SUCCESS, label: 'Completed' },
] as const;

interface MissionCardProps {
  campaignId: string;
  mission: IMission;
}

export function MissionCard({
  campaignId,
  mission,
}: MissionCardProps): React.ReactElement {
  const contract = isContract(mission) ? (mission as IContract) : null;
  // A contract this build cannot process is shown read-only (S1b): no launch,
  // and it says why.
  const inertReason = contract ? contractInertReason(contract) : null;

  const fightable =
    mission.status === MissionStatus.ACTIVE && inertReason === null;

  return (
    <CampaignPanel
      level={3}
      data-testid={`mission-card-${mission.id}`}
      title={mission.name}
      note={mission.description}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {contract && <Badge variant="amber">Contract</Badge>}
          {inertReason && (
            <span
              title={
                inertReason === 'newer-rules'
                  ? 'This contract uses rules from a newer version of MekStation. You can read it here, but it will not advance or pay until you update.'
                  : 'This contract has data this version of MekStation cannot read. You can look at it here, but it will not advance or pay.'
              }
            >
              <Badge
                variant="warning"
                data-testid={`mission-inert-${mission.id}`}
              >
                {inertReason === 'newer-rules'
                  ? 'Needs a Newer MekStation'
                  : 'Unreadable Contract Data'}
              </Badge>
            </span>
          )}
          <Badge
            variant={STATUS_VARIANT[mission.status]}
            data-testid={`mission-status-${mission.id}`}
          >
            {mission.status}
          </Badge>
        </div>
      }
    >
      <div className="text-text-theme-primary flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        {contract && (
          <>
            <CampaignFact icon="players" word="Employer">
              {contract.employerId}
            </CampaignFact>
            <span>Target: {contract.targetId}</span>
            <CampaignFact icon="money" word="Base Payment">
              {contract.paymentTerms.basePayment.format()}
            </CampaignFact>
            <span>Salvage Rights: {contractSalvageShare(contract)}</span>
          </>
        )}
        {mission.systemId && (
          <CampaignFact icon="location" word="System">
            {mission.systemId}
          </CampaignFact>
        )}
        {contract?.startDate && (
          <CampaignFact icon="calendar" word="Start Date">
            {formatCampaignDate(new Date(contract.startDate))}
          </CampaignFact>
        )}
        {contract?.endDate && (
          <CampaignFact icon="hold-at-end" word="End Date">
            {formatCampaignDate(new Date(contract.endDate))}
          </CampaignFact>
        )}
      </div>
      <CampaignFactList
        className="mt-2 sm:grid-cols-2"
        facts={[
          ...(contract && inertReason === null
            ? [...contractTermFacts(contract), ...contractProgress(contract)]
            : []),
          {
            label: 'Scenarios',
            value:
              mission.scenarioIds.length > 0
                ? `${mission.scenarioIds.length} (deployment available)`
                : '0',
          },
        ]}
      />

      {fightable && contract && (
        <ContractBattleList campaignId={campaignId} contract={contract} />
      )}

      {fightable && (contract || openBattles(mission).length === 0) && (
        <div className="border-border-theme mt-4 flex flex-wrap justify-end gap-2 border-t pt-3">
          {contract && <EndContractButton contract={contract} />}
          {openBattles(mission).length === 0 && (
            <CampaignLinkButton
              variant="primary"
              className="min-h-11"
              href={`/gameplay/campaigns/${encodeURIComponent(
                campaignId,
              )}/missions/${encodeURIComponent(mission.id)}/launch`}
              data-testid={`mission-launch-${mission.id}`}
            >
              Launch
            </CampaignLinkButton>
          )}
        </div>
      )}
    </CampaignPanel>
  );
}

// =============================================================================
// Main Page Component
// =============================================================================

export default function MissionsPage(): React.ReactElement {
  const shell = useCampaignPageShell('Missions');
  const [filter, setFilter] = useState<'all' | MissionStatus>('all');

  // Hydration fix — see PT-102 (`src/pages/gameplay/campaigns/index.tsx`).
  // Show loading state during SSR/hydration
  const pending = renderPendingCampaignPage(shell, {
    title: 'Missions',
    subtitle: 'Loading missions...',
  });
  if (pending) return pending;

  const campaign = getLoadedCampaign(shell);

  // Convert Map to array and filter
  const allMissions = Array.from(campaign.missions.values());
  const filteredMissions =
    filter === 'all'
      ? allMissions
      : allMissions.filter((m) => m.status === filter);

  return (
    <PageLayout
      title="Missions"
      subtitle={`${campaign.name} - ${allMissions.length} total missions`}
      maxWidth="wide"
      breadcrumbs={shell.breadcrumbs}
    >
      {/* Navigation Tabs */}
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="missions"
        coopSession={campaign.coopSession}
      />

      {/* Filter Tabs */}
      {allMissions.length > 0 && (
        <div
          role="group"
          aria-label="Mission Status"
          className="mb-4 flex flex-wrap gap-2"
        >
          {FILTERS.map(({ id, label }) => (
            <Button
              key={id}
              size="sm"
              variant={filter === id ? 'primary' : 'secondary'}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label} (
              {id === 'all'
                ? allMissions.length
                : allMissions.filter((m) => m.status === id).length}
              )
            </Button>
          ))}
        </div>
      )}

      {/* Missions Grid */}
      {filteredMissions.length === 0 ? (
        <EmptyState
          icon={<AppIcon name="mission" size="feature" />}
          title={filter === 'all' ? 'No Missions' : `No ${filter} Missions`}
          message={
            filter === 'all'
              ? 'This campaign has no missions or contracts yet.'
              : `No missions with status: ${filter}`
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredMissions.map((mission) => (
            <MissionCard
              key={mission.id}
              campaignId={campaign.id}
              mission={mission}
            />
          ))}
        </div>
      )}
      <CampaignAvailabilityFooter
        campaignId={campaign.id}
        coopSession={campaign.coopSession}
      />
    </PageLayout>
  );
}
