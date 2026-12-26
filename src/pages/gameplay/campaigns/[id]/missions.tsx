/**
 * Campaign Missions Page
 * View and manage contracts and missions.
 */
import Link from 'next/link';
import { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignAvailabilityFooter } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignFactList } from '@/components/campaign/CampaignFactList';
import { CampaignNavigation } from '@/components/campaign/CampaignNavigation';
import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact } from '@/components/campaign/CampaignRow';
import { WaitingContractStart } from '@/components/campaign/ContractStart';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop/CampaignCoopRouteSurfaceConnected';
import { CoopBattleNotice } from '@/components/campaign/coop/CoopBattleNotice';
import { LastBattleResult } from '@/components/campaign/coop/LastBattleResult';
import { useCoopBattles } from '@/components/campaign/coop/useCoopBattles';
import {
  Badge,
  buttonClasses,
  EmptyState,
  PageLayout,
  TabPanel,
  Tabs,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { openBattles } from '@/lib/campaign/contracts/contractBattles';
import { contractUnderOptions } from '@/lib/campaign/contracts/contractTerms';
import {
  getLoadedCampaign,
  renderPendingCampaignPage,
  useCampaignPageShell,
} from '@/pages-modules/gameplay/campaigns/campaignPageShell';
import { ContractBattleList } from '@/pages-modules/gameplay/campaigns/ContractBattleList';
import { EndContractButton } from '@/pages-modules/gameplay/campaigns/EndContractButton';
import { InterdictConvoyButton } from '@/pages-modules/gameplay/campaigns/InterdictConvoyButton';
import {
  contractProgress,
  contractPayTotals,
  contractSalvageShare,
  contractTermFacts,
} from '@/pages-modules/gameplay/campaigns/missionContractDisplay';
import { RentFacilitiesButton } from '@/pages-modules/gameplay/campaigns/RentFacilitiesButton';
import { UncheckedBattleNotice } from '@/pages-modules/gameplay/campaigns/UncheckedBattleNotice';
import { useUnfinishedBattles } from '@/pages-modules/gameplay/games/useUnfinishedBattles';
import {
  contractInertReason,
  hasContractStarted,
} from '@/types/campaign/ContractLifecycleRules';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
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

/** Joins the status tabs to the missions below them. */
const TABS_ID = 'mission-status';

/** The mission runs, and this version of MekStation can act on it. */
function isRunning(mission: IMission): boolean {
  return (
    mission.status === MissionStatus.ACTIVE &&
    (!isContract(mission) || contractInertReason(mission as IContract) === null)
  );
}

/** A battle of this mission can be launched from its card on `today`. */
const isFightable = (mission: IMission, today: Date): boolean =>
  isRunning(mission) &&
  (!isContract(mission) || hasContractStarted(mission, today));

interface MissionCardProps {
  campaignId: string;
  mission: IMission;
  /** Its options and day decide whether salvage is paid in cash. */
  campaign?: ICampaign;
  /** The mission to go on with: its button is the main one of the page. */
  next?: boolean;
  /** What the page knows of the mission's shared battle. */
  notice?: React.ReactNode;
  /** Whether that battle has to be counted before the next one starts. */
  battleOpen?: boolean;
  /** Given while nobody can tell whether a shared battle runs; asks again. */
  onRetryBattles?: () => void;
}

export function MissionCard({
  campaignId,
  mission,
  campaign,
  next = false,
  notice,
  battleOpen = false,
  onRetryBattles,
}: MissionCardProps): React.ReactElement {
  const contract = isContract(mission) ? (mission as IContract) : null;
  // A contract this build cannot process is shown read-only (S1b): no launch,
  // and it says why.
  const inertReason = contract ? contractInertReason(contract) : null;

  const running = isRunning(mission);
  const offersBattles = openBattles(mission).length > 0;
  // An offered battle is continued in its own row.
  const unfinished = useUnfinishedBattles({
    encounterIds: running && !offersBattles ? mission.scenarioIds : [],
  });
  const started = unfinished.battles?.[0];
  const recheck =
    onRetryBattles ??
    (unfinished.incomplete && !started ? unfinished.retry : undefined);
  const waiting =
    running &&
    contract !== null &&
    campaign !== undefined &&
    !hasContractStarted(contract, campaign.currentDate);

  // With weekly battles, one the player starts while none is offered is extra.
  const extra = contract?.battles !== undefined;

  return (
    <CampaignPanel
      level={3}
      data-testid={`mission-card-${mission.id}`}
      title={mission.name}
      note={mission.description}
      actions={
        <div className="flex flex-wrap items-center gap-2">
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
            variant={waiting ? 'blue' : STATUS_VARIANT[mission.status]}
            data-testid={`mission-status-${mission.id}`}
          >
            {waiting ? 'Not Started' : mission.status}
          </Badge>
        </div>
      }
    >
      {notice}
      {waiting && (
        <WaitingContractStart campaign={campaign} contract={contract} />
      )}
      <div className="text-text-theme-primary flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        {contract && (
          <>
            <CampaignFact icon="players" word="Employer">
              {contract.employerId}
            </CampaignFact>
            <span>Target: {contract.targetId}</span>
          </>
        )}
        {mission.systemId && (
          <CampaignFact icon="location" word="System">
            {mission.systemId}
          </CampaignFact>
        )}
        {contract?.startDate && contract.endDate && (
          <CampaignFact icon="calendar" word="Dates">
            {formatCampaignDate(new Date(contract.startDate))} –{' '}
            {formatCampaignDate(new Date(contract.endDate))}
          </CampaignFact>
        )}
      </div>
      <CampaignFactList
        className="mt-2 sm:grid-cols-2"
        facts={[
          ...(contract
            ? [
                {
                  label: 'Base Payment',
                  value: (
                    <>
                      <AppIcon name="c-bills" size="inline" />{' '}
                      {contract.paymentTerms.basePayment.format()}
                    </>
                  ),
                },
                ...(inertReason === null &&
                !isTerminalMissionStatus(contract.status)
                  ? contractPayTotals(contract)
                  : []),
                {
                  label: 'Salvage Rights',
                  value: contractSalvageShare(contract, campaign),
                },
              ]
            : []),
          ...(contract && inertReason === null
            ? [...contractTermFacts(contract), ...contractProgress(contract)]
            : []),
          ...(mission.scenarioIds.length > 0
            ? [
                {
                  label: 'Scenarios',
                  value: mission.scenarioIds.length,
                },
              ]
            : []),
        ]}
      />

      {running && contract && (
        <ContractBattleList
          campaignId={campaignId}
          contract={contract}
          next={next}
        />
      )}

      {running && (contract || (!offersBattles && !battleOpen)) && (
        <div className="border-border-theme mt-4 flex flex-wrap justify-end gap-2 border-t pt-3 empty:hidden">
          {contract && (
            <EndContractButton contract={contract} battleOpen={battleOpen} />
          )}
          {contract && !waiting && <RentFacilitiesButton contract={contract} />}
          {contract && !battleOpen && !waiting && (
            <InterdictConvoyButton contract={contract} />
          )}
          {!offersBattles && !battleOpen && !waiting && recheck && (
            <UncheckedBattleNotice onRetry={recheck} />
          )}
          {!offersBattles && !battleOpen && !waiting && !recheck && (
            <>
              {extra && !started && (
                <p className="text-text-theme-secondary order-first w-full text-[13px]">
                  No battle is offered now. You can fight an extra one, which
                  counts like any other.
                </p>
              )}
              <Link
                prefetch={false}
                className={buttonClasses(
                  next && (started || !extra) ? 'primary' : 'secondary',
                )}
                href={
                  started?.href ??
                  `/gameplay/campaigns/${encodeURIComponent(
                    campaignId,
                  )}/missions/${encodeURIComponent(mission.id)}/launch`
                }
                data-testid={`mission-launch-${mission.id}`}
              >
                {started
                  ? 'Continue Battle'
                  : extra
                    ? 'Launch Extra Battle'
                    : 'Launch'}
              </Link>
            </>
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
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const session = shell.campaign?.coopSession;
  const { battles, unchecked, refresh } = useCoopBattles(
    shell.campaign?.id,
    session,
  );

  // Hydration fix — see PT-102 (`src/pages/gameplay/campaigns/index.tsx`).
  // Show loading state during SSR/hydration
  const pending = renderPendingCampaignPage(shell, {
    title: 'Missions',
    subtitle: 'Loading missions...',
  });
  if (pending) return pending;

  const campaign = getLoadedCampaign(shell);

  // Convert Map to array and filter,
  // with each contract's shares under the options of today.
  const allMissions = Array.from(campaign.missions.values(), (mission) =>
    isContract(mission)
      ? contractUnderOptions(campaign.options, mission)
      : mission,
  );
  const filteredMissions =
    filter === 'all'
      ? allMissions
      : allMissions.filter((m) => m.status === filter);
  const fightable = filteredMissions.filter((mission) =>
    isFightable(mission, campaign.currentDate),
  );
  const nextMission =
    fightable.find((mission) => openBattles(mission).length > 0) ??
    fightable[0];

  return (
    <PageLayout
      title="Missions"
      subtitle={campaign.name}
      maxWidth="wide"
      breadcrumbs={shell.breadcrumbs}
      hideBreadcrumbsOnPhone
    >
      {/* Navigation Tabs */}
      <CampaignNavigation
        campaignId={campaign.id}
        currentPage="missions"
        coopSession={campaign.coopSession}
      />

      <CampaignCoopRouteSurfaceConnected
        campaign={campaign}
        routeId="missions"
        onBattleNews={refresh}
      />

      {allMissions.length === 0 ? (
        <EmptyState
          icon={<AppIcon name="mission" size="feature" />}
          title="No Missions"
          message="A contract from the market brings the first mission."
          action={
            <Link
              prefetch={false}
              className={buttonClasses('primary')}
              href={`/gameplay/campaigns/${encodeURIComponent(campaign.id)}/contract-market`}
            >
              Browse Contracts
            </Link>
          }
        />
      ) : (
        <>
          <Tabs
            idBase={TABS_ID}
            label="Mission Status"
            className="mb-4"
            tabs={FILTERS.map(({ id, label }) => ({
              id,
              label,
              count:
                id === 'all'
                  ? allMissions.length
                  : allMissions.filter((m) => m.status === id).length,
            }))}
            active={filter}
            onChange={setFilter}
          />
          <TabPanel idBase={TABS_ID} active={filter}>
            {filteredMissions.length === 0 ? (
              <EmptyState
                icon={<AppIcon name="mission" size="feature" />}
                title={`No ${FILTERS.find(({ id }) => id === filter)?.label} Missions`}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {filteredMissions.map((mission) => {
                  const battle = battles.find(
                    ({ missionId }) => missionId === mission.id,
                  );
                  const battleOpen = !!battle && battle.state !== 'no-result';
                  return (
                    <MissionCard
                      key={mission.id}
                      campaignId={campaign.id}
                      mission={mission}
                      campaign={campaign}
                      next={mission === nextMission && !battleOpen}
                      battleOpen={battleOpen}
                      onRetryBattles={
                        unchecked && !battle ? () => void refresh() : undefined
                      }
                      notice={
                        battle ? (
                          <CoopBattleNotice
                            campaignId={campaign.id}
                            sessionId={getCoopMatchId(session)}
                            battle={battle}
                            isHost={session?.mode === 'host'}
                            onRecorded={refresh}
                          />
                        ) : session ? (
                          <LastBattleResult
                            campaign={campaign}
                            missionId={mission.id}
                          />
                        ) : undefined
                      }
                    />
                  );
                })}
              </div>
            )}
          </TabPanel>
        </>
      )}
      <CampaignAvailabilityFooter
        campaignId={campaign.id}
        coopSession={campaign.coopSession}
      />
    </PageLayout>
  );
}
