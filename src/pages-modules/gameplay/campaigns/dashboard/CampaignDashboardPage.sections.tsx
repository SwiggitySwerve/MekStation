import React, { useId } from 'react';
import { useStore } from 'zustand';

import type { IMissionReadinessUnitProjection } from '@/lib/campaign/readiness/missionReadinessProjection';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { UnitReadinessReasons } from '@/components/campaign/missionLaunchReadinessPanel';
import {
  computeDamagePercent,
  UnitStateBadges,
} from '@/components/campaign/RosterStateCards';
import { Badge, Button, EmptyState, PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { KindSign } from '@/components/ui/LogKind';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { BATTLE_RESULT_LABEL } from '@/types/gameplay/BattleResult';

import type {
  CampaignMissionHistoryItem,
  CampaignRosterUnit,
} from './CampaignDashboardPage.types';

import {
  getMissionResultBadge,
  pendingSaveAction,
} from './CampaignDashboardPage.utils';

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
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
    >
      <EmptyState
        icon={<AppIcon name="warning" size="feature" />}
        title="Campaign Not Found"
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

/** Phones share a visible verb, while each button keeps its full name. */
function AdvanceLabel({
  by,
}: {
  by: 'Day' | 'Week' | 'Month';
}): React.ReactElement {
  return (
    <span>
      <span className="max-sm:sr-only">Advance </span>
      {by}
    </span>
  );
}

export function CampaignHeaderContent({
  currentDate,
  onAdvanceDay,
  onAdvanceWeek,
  onAdvanceMonth,
  isAdvancing = false,
}: CampaignHeaderContentProps): React.ReactElement {
  const mode = useStore(
    useCampaignStore(),
    (s) => s.campaign?.coopSession?.mode,
  );
  const saveFirst = useCampaignPersistenceStore(
    (s) => pendingSaveAction(mode, s) === 'manual',
  );
  return (
    <div className="flex flex-wrap items-center gap-4 max-sm:w-full max-sm:justify-between max-sm:gap-2">
      <div className="sm:text-right">
        <p className="text-text-theme-secondary text-sm">Current Date</p>
        <p className="text-text-theme-primary text-card">
          <time
            dateTime={currentDate.toISOString().slice(0, 10)}
            data-testid="day-advance-current-date"
          >
            {formatCampaignDate(currentDate)}
          </time>
        </p>
      </div>
      <HostOnly to="advance the day">
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-hidden="true"
            className="text-text-theme-secondary text-sm sm:hidden"
          >
            Advance
          </span>
          <Button
            variant="secondary"
            onClick={onAdvanceMonth}
            disabled={isAdvancing}
            data-testid="advance-month-btn"
          >
            <AdvanceLabel by="Month" />
          </Button>
          <Button
            variant="secondary"
            onClick={onAdvanceWeek}
            disabled={isAdvancing}
            data-testid="advance-week-btn"
          >
            <AdvanceLabel by="Week" />
          </Button>
          <Button
            variant={saveFirst ? 'secondary' : 'primary'}
            onClick={onAdvanceDay}
            disabled={isAdvancing}
            data-testid="advance-day-btn"
          >
            <AdvanceLabel by="Day" />
          </Button>
        </div>
      </HostOnly>
    </div>
  );
}

interface CampaignOperationsCardProps {
  finishedCount: number;
  missions: readonly CampaignMissionHistoryItem[];
  isGenerating: boolean;
  isGenerateDisabled: boolean;
  readinessSummary?: string;
  onGenerateMission: () => void;
}

/** The battles so far, and the button that makes the next one. */
export function CampaignOperationsCard({
  finishedCount,
  missions,
  isGenerating,
  isGenerateDisabled,
  readinessSummary,
  onGenerateMission,
}: CampaignOperationsCardProps): React.ReactElement {
  const reasonId = useId();
  return (
    <CampaignPanel
      className="mb-6"
      title="Missions"
      note={`${finishedCount} mission${finishedCount === 1 ? '' : 's'} completed`}
      actions={
        <HostOnly to="generate a mission">
          <Button
            onClick={onGenerateMission}
            disabled={isGenerateDisabled}
            aria-describedby={readinessSummary ? reasonId : undefined}
            data-testid="generate-mission-btn"
          >
            {isGenerating ? 'Generating...' : 'Generate Mission'}
          </Button>
        </HostOnly>
      }
    >
      <HostOnly>
        {readinessSummary ? (
          <p
            id={reasonId}
            className="text-text-theme-secondary text-sm"
            data-testid="campaign-operations-readiness-summary"
          >
            {readinessSummary}
          </p>
        ) : null}
      </HostOnly>
      {missions.length > 0 && (
        <ul className="mt-3 space-y-2">
          {missions.map((mission) => (
            <CampaignRow
              key={mission.id}
              data-testid="mission-history-item"
              title={mission.name}
              facts={`#${mission.missionNumber}`}
              actions={
                <Badge
                  variant={getMissionResultBadge(mission.result)}
                  size="sm"
                >
                  {mission.result === 'pending' ? (
                    'In Progress'
                  ) : (
                    <KindSign
                      kind={mission.result}
                      word={BATTLE_RESULT_LABEL[mission.result]}
                    />
                  )}
                </Badge>
              }
            />
          ))}
        </ul>
      )}
    </CampaignPanel>
  );
}

interface CampaignRosterCardProps {
  /** The force in numbers, under the title. */
  counts?: React.ReactNode;
  units: CampaignRosterUnit[];
  readinessByUnitId?: ReadonlyMap<string, IMissionReadinessUnitProjection>;
}

/**
 * The share of armor and structure this unit has lost, as on its roster card:
 * a bar, or a notice when the unit has a combat record and no maxima to
 * measure it against.
 */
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
    if (!record) return 0;
    const limits = campaign?.unitMaxStates?.[unitId];
    return limits ? computeDamagePercent(record, limits) : null;
  });
  if (percent === null) {
    return (
      <p
        className="text-text-theme-muted mt-2 text-xs italic"
        data-testid="roster-unit-damage-unavailable"
      >
        Maxima unavailable
      </p>
    );
  }
  if (percent === 0) return null;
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
  counts,
  units,
  readinessByUnitId,
}: CampaignRosterCardProps): React.ReactElement {
  return (
    <CampaignPanel className="mb-6" title="Roster" note={counts}>
      {units.length === 0 ? (
        <EmptyState
          title="No Units in Roster"
          message="Create a new campaign with units to get started."
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {units.map((unit) => (
            <CampaignRow
              key={unit.unitId}
              className={unit.readiness === 'Destroyed' ? 'opacity-50' : ''}
              data-testid="roster-unit-card"
              title={unit.unitName}
              actions={
                <UnitStateBadges
                  readiness={unit.readiness}
                  status={readinessByUnitId?.get(unit.unitId)?.status}
                />
              }
            >
              <UnitReadinessReasons
                unitId={unit.unitId}
                reasons={readinessByUnitId?.get(unit.unitId)?.reasons ?? []}
              />
              {unit.readiness !== 'Destroyed' && (
                <DashboardRosterUnitDamageBar unitId={unit.unitId} />
              )}
            </CampaignRow>
          ))}
        </ul>
      )}
    </CampaignPanel>
  );
}
