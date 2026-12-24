/**
 * Campaign Missions Page
 * View and manage contracts and missions.
 */
import Link from 'next/link';
import { useState } from 'react';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { PageLayout, Card, EmptyState, Badge } from '@/components/ui';
import { SvgIcon } from '@/components/ui/SvgIcon';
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

interface MissionCardProps {
  campaignId: string;
  mission: IMission;
}

export function MissionCard({
  campaignId,
  mission,
}: MissionCardProps): React.ReactElement {
  const getStatusColor = (status: MissionStatus): string => {
    switch (status) {
      case MissionStatus.ACTIVE:
        return 'bg-yellow-500/20 text-yellow-400';
      case MissionStatus.SUCCESS:
        return 'bg-green-500/20 text-green-400';
      case MissionStatus.FAILED:
      case MissionStatus.BREACH:
        return 'bg-red-500/20 text-red-400';
      case MissionStatus.PENDING:
        return 'bg-blue-500/20 text-blue-400';
      default:
        return 'bg-surface-raised/20 text-text-theme-secondary';
    }
  };

  const contract = isContract(mission) ? (mission as IContract) : null;
  // A contract this build cannot process is shown read-only (S1b): no launch,
  // and it says why.
  const inertReason = contract ? contractInertReason(contract) : null;

  const fightable =
    mission.status === MissionStatus.ACTIVE && inertReason === null;

  return (
    <Card className="p-4" data-testid={`mission-card-${mission.id}`}>
      <div className="mb-3 flex items-start justify-between">
        <div className="flex-1">
          <div className="mb-1 flex items-center gap-2">
            <h3 className="text-text-theme-primary text-lg font-semibold">
              {mission.name}
            </h3>
            {contract && (
              <Badge className="bg-accent/20 text-accent">Contract</Badge>
            )}
            {inertReason && (
              <span
                title={
                  inertReason === 'newer-rules'
                    ? 'This contract uses rules from a newer version of MekStation. You can read it here, but it will not advance or pay until you update.'
                    : 'This contract has data this version of MekStation cannot read. You can look at it here, but it will not advance or pay.'
                }
              >
                <Badge
                  className="bg-amber-500/20 text-amber-400"
                  data-testid={`mission-inert-${mission.id}`}
                >
                  {inertReason === 'newer-rules'
                    ? 'Needs a Newer MekStation'
                    : 'Unreadable Contract Data'}
                </Badge>
              </span>
            )}
          </div>
          {mission.description && (
            <p className="text-text-theme-secondary text-sm">
              {mission.description}
            </p>
          )}
        </div>
        <Badge
          className={getStatusColor(mission.status)}
          data-testid={`mission-status-${mission.id}`}
        >
          {mission.status}
        </Badge>
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        {contract && (
          <>
            <div>
              <p className="text-text-theme-secondary">Employer</p>
              <p className="text-text-theme-primary">{contract.employerId}</p>
            </div>
            <div>
              <p className="text-text-theme-secondary">Target</p>
              <p className="text-text-theme-primary">{contract.targetId}</p>
            </div>
            <div>
              <p className="text-text-theme-secondary">Base Payment</p>
              <p className="text-text-theme-primary">
                {contract.paymentTerms.basePayment.format()}
              </p>
            </div>
            <div>
              <p className="text-text-theme-secondary">Salvage Rights</p>
              <p className="text-text-theme-primary">
                {contractSalvageShare(contract)}
              </p>
            </div>
            {inertReason === null &&
              [
                ...contractTermFacts(contract),
                ...contractProgress(contract),
              ].map(({ label, value }) => (
                <div key={label}>
                  <p className="text-text-theme-secondary">{label}</p>
                  <p className="text-text-theme-primary">{value}</p>
                </div>
              ))}
          </>
        )}

        {mission.systemId && (
          <div>
            <p className="text-text-theme-secondary">System</p>
            <p className="text-text-theme-primary">{mission.systemId}</p>
          </div>
        )}

        <div>
          <p className="text-text-theme-secondary">Scenarios</p>
          <p className="text-text-theme-primary">
            {mission.scenarioIds.length}
            {mission.scenarioIds.length > 0 && (
              <span className="text-text-theme-muted ml-1 text-xs">
                (deployment available)
              </span>
            )}
          </p>
        </div>
      </div>

      {contract && (contract.startDate || contract.endDate) && (
        <div className="border-border-theme mt-3 grid grid-cols-2 gap-3 border-t pt-3 text-sm">
          {contract.startDate && (
            <div>
              <p className="text-text-theme-secondary">Start Date</p>
              <p className="text-text-theme-primary">
                {formatCampaignDate(new Date(contract.startDate))}
              </p>
            </div>
          )}
          {contract.endDate && (
            <div>
              <p className="text-text-theme-secondary">End Date</p>
              <p className="text-text-theme-primary">
                {formatCampaignDate(new Date(contract.endDate))}
              </p>
            </div>
          )}
        </div>
      )}

      {fightable && contract && (
        <ContractBattleList campaignId={campaignId} contract={contract} />
      )}

      {fightable && (contract || openBattles(mission).length === 0) && (
        <div className="border-border-theme mt-4 flex flex-wrap justify-end gap-2 border-t pt-3">
          {contract && <EndContractButton contract={contract} />}
          {openBattles(mission).length === 0 && (
            <Link
              href={`/gameplay/campaigns/${encodeURIComponent(
                campaignId,
              )}/missions/${encodeURIComponent(mission.id)}/launch`}
              className="bg-accent hover:bg-accent/90 text-on-accent rounded px-4 py-2 text-sm font-semibold transition-colors"
              data-testid={`mission-launch-${mission.id}`}
            >
              Launch
            </Link>
          )}
        </div>
      )}
    </Card>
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
        <Card className="mb-6">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setFilter('all')}
              className={`rounded px-4 py-2 transition-colors ${
                filter === 'all'
                  ? 'bg-accent text-on-accent'
                  : 'bg-surface-raised text-text-theme-secondary hover:bg-surface-deep'
              }`}
            >
              All ({allMissions.length})
            </button>
            <button
              onClick={() => setFilter(MissionStatus.PENDING)}
              className={`rounded px-4 py-2 transition-colors ${
                filter === MissionStatus.PENDING
                  ? 'bg-accent text-on-accent'
                  : 'bg-surface-raised text-text-theme-secondary hover:bg-surface-deep'
              }`}
            >
              Pending (
              {
                allMissions.filter((m) => m.status === MissionStatus.PENDING)
                  .length
              }
              )
            </button>
            <button
              onClick={() => setFilter(MissionStatus.ACTIVE)}
              className={`rounded px-4 py-2 transition-colors ${
                filter === MissionStatus.ACTIVE
                  ? 'bg-accent text-on-accent'
                  : 'bg-surface-raised text-text-theme-secondary hover:bg-surface-deep'
              }`}
            >
              Active (
              {
                allMissions.filter((m) => m.status === MissionStatus.ACTIVE)
                  .length
              }
              )
            </button>
            <button
              onClick={() => setFilter(MissionStatus.SUCCESS)}
              className={`rounded px-4 py-2 transition-colors ${
                filter === MissionStatus.SUCCESS
                  ? 'bg-accent text-on-accent'
                  : 'bg-surface-raised text-text-theme-secondary hover:bg-surface-deep'
              }`}
            >
              Completed (
              {
                allMissions.filter((m) => m.status === MissionStatus.SUCCESS)
                  .length
              }
              )
            </button>
          </div>
        </Card>
      )}

      {/* Missions Grid */}
      {filteredMissions.length === 0 ? (
        <EmptyState
          icon={
            <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
              <SvgIcon
                size="feature"
                className="text-text-theme-muted h-8 w-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01"
                />
              </SvgIcon>
            </div>
          }
          title={filter === 'all' ? 'No missions' : `No ${filter} missions`}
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
