import React from 'react';
import { useStore } from 'zustand';

import type { IMissionReadinessUnitProjection } from '@/lib/campaign/readiness/missionReadinessProjection';

import { UnitReadinessReasons } from '@/components/campaign/missionLaunchReadinessPanel';
import { computeDamagePercent } from '@/components/campaign/RosterStateCards';
import { Badge, Button, Card, EmptyState, PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import type {
  CampaignDashboardCampaign,
  CampaignRosterUnit,
} from './CampaignDashboardPage.types';

import { getReadinessBadge } from './CampaignDashboardPage.utils';

interface StatCardProps {
  label: string;
  value: string | number;
  icon?: React.ReactNode;
}

function StatCard({ label, value, icon }: StatCardProps): React.ReactElement {
  return (
    <Card className="p-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-text-theme-secondary mb-1 text-sm">{label}</p>
          <p className="text-text-theme-primary text-3xl font-bold">{value}</p>
        </div>
        {icon && <div className="text-accent opacity-50">{icon}</div>}
      </div>
    </Card>
  );
}

export function CampaignLoadingState(): React.ReactElement {
  return (
    <PageLayout title="Campaign" subtitle="Loading campaign..." maxWidth="wide">
      <div className="animate-pulse">
        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((index) => (
            <Card key={index} className="h-32">
              <div className="h-full" />
            </Card>
          ))}
        </div>
      </div>
    </PageLayout>
  );
}

interface CampaignNotFoundStateProps {
  onCreateCampaign: () => void;
}

export function CampaignNotFoundState({
  onCreateCampaign,
}: CampaignNotFoundStateProps): React.ReactElement {
  return (
    <PageLayout
      title="Campaign Not Found"
      subtitle="The requested campaign could not be found"
      maxWidth="wide"
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
    >
      <EmptyState
        icon={
          <div className="bg-surface-raised/50 mx-auto flex h-16 w-16 items-center justify-center rounded-full">
            <AppIcon
              name="warning"
              size="feature"
              className="text-text-theme-muted"
            />
          </div>
        }
        title="Campaign not found"
        message="No campaign is currently loaded. Create a new campaign to get started."
        action={
          <Button variant="primary" onClick={onCreateCampaign}>
            Create Campaign
          </Button>
        }
      />
    </PageLayout>
  );
}

interface CampaignHeaderContentProps {
  currentDate: Date;
  onAdvanceDay: () => void;
  onAdvanceWeek: () => void;
  onAdvanceMonth: () => void;
  /** A day advance is in flight: all three buttons are disabled. */
  isAdvancing?: boolean;
}

export function CampaignHeaderContent({
  currentDate,
  onAdvanceDay,
  onAdvanceWeek,
  onAdvanceMonth,
  isAdvancing = false,
}: CampaignHeaderContentProps): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="text-right">
        <p className="text-text-theme-secondary text-sm">Current Date</p>
        <p className="text-text-theme-primary text-lg font-semibold">
          {formatCampaignDate(currentDate)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          onClick={onAdvanceDay}
          disabled={isAdvancing}
          data-testid="advance-day-btn"
        >
          Advance Day
        </Button>
        <Button
          variant="secondary"
          onClick={onAdvanceWeek}
          disabled={isAdvancing}
          data-testid="advance-week-btn"
        >
          Advance Week
        </Button>
        <Button
          variant="secondary"
          onClick={onAdvanceMonth}
          disabled={isAdvancing}
          data-testid="advance-month-btn"
        >
          Advance Month
        </Button>
      </div>
    </div>
  );
}

interface CampaignStatsGridProps {
  campaign: CampaignDashboardCampaign;
}

export function CampaignStatsGrid({
  campaign,
}: CampaignStatsGridProps): React.ReactElement {
  // Per PR4 of `wire-iperson-hard-cutover`: roster store is the canonical
  // personnel source — no legacy `campaign.personnel.size` fallback.
  const personnelCount = useCampaignRosterStore((s) => s.pilots.length);
  return (
    <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
      <StatCard
        label="Personnel"
        value={personnelCount}
        icon={<AppIcon name="pilot" size="feature" />}
      />
      <StatCard
        label="Forces"
        value={campaign.forces.size}
        icon={<AppIcon name="force" size="feature" />}
      />
      <StatCard
        label="Missions"
        value={campaign.missions.size}
        icon={<AppIcon name="mission" size="feature" />}
      />
      <StatCard
        label="Balance"
        value={campaign.finances.balance.format()}
        icon={<AppIcon name="money" size="feature" />}
      />
    </div>
  );
}

interface CampaignOperationsCardProps {
  missionCount: number;
  isGenerating: boolean;
  isGenerateDisabled: boolean;
  readinessSummary?: string;
  onGenerateMission: () => void;
}

export function CampaignOperationsCard({
  missionCount,
  isGenerating,
  isGenerateDisabled,
  readinessSummary,
  onGenerateMission,
}: CampaignOperationsCardProps): React.ReactElement {
  return (
    <Card className="mb-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-text-theme-primary text-lg font-semibold">
            Operations
          </h2>
          <p className="text-text-theme-secondary text-sm">
            {missionCount} missions completed
          </p>
        </div>
        <Button
          variant="primary"
          onClick={onGenerateMission}
          disabled={isGenerateDisabled}
          data-testid="generate-mission-btn"
        >
          {isGenerating ? 'Generating...' : 'Generate Mission'}
        </Button>
      </div>
      {readinessSummary ? (
        <p
          className="text-text-theme-secondary mt-3 text-sm"
          data-testid="campaign-operations-readiness-summary"
        >
          {readinessSummary}
        </p>
      ) : null}
    </Card>
  );
}

interface CampaignRosterCardProps {
  units: CampaignRosterUnit[];
  readinessByUnitId?: ReadonlyMap<string, IMissionReadinessUnitProjection>;
}

/** The share of armor and structure this unit has lost, as on its roster card. */
function DashboardRosterUnitDamageBar({
  unitId,
}: {
  unitId: string;
}): React.ReactElement | null {
  const storeApi = useCampaignStore();
  // The selector returns a single number — re-renders fire only when
  // the percent value changes, not on every unrelated campaign-store
  // write.
  const percent = useStore(storeApi, ({ campaign }) => {
    const record = campaign?.unitCombatStates[unitId];
    const limits = campaign?.unitMaxStates?.[unitId];
    return record && limits ? computeDamagePercent(record, limits) : null;
  });
  if (!percent) return null;
  return (
    <div className="mt-2">
      <div className="bg-surface-raised h-1.5 overflow-hidden rounded-full">
        <div
          className="h-full bg-gradient-to-r from-yellow-500 to-red-500"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export function CampaignRosterCard({
  units,
  readinessByUnitId,
}: CampaignRosterCardProps): React.ReactElement {
  return (
    <Card className="mb-6">
      <h2 className="text-text-theme-primary mb-4 text-lg font-semibold">
        Roster
      </h2>
      {units.length === 0 ? (
        <p className="text-text-theme-muted py-4 text-center text-sm">
          No units in roster. Create a new campaign with units to get started.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {units.map((unit) => (
            <div
              key={unit.unitId}
              className={`bg-surface-deep border-border-theme-subtle rounded-lg border p-4 ${
                unit.readiness === 'Destroyed' ? 'opacity-50' : ''
              }`}
              data-testid="roster-unit-card"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-text-theme-primary font-semibold">
                  {unit.unitName}
                </span>
                <Badge variant={getReadinessBadge(unit.readiness)} size="sm">
                  {unit.readiness}
                </Badge>
              </div>
              <UnitReadinessReasons
                unitId={unit.unitId}
                reasons={readinessByUnitId?.get(unit.unitId)?.reasons ?? []}
              />
              {unit.readiness === 'Damaged' && (
                <DashboardRosterUnitDamageBar unitId={unit.unitId} />
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
