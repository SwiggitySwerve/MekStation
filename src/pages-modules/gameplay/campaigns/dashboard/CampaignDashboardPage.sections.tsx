import React, { useId, useState } from 'react';
import { useStore } from 'zustand';

import type { IMissionReadinessUnitProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ICoopSession } from '@/types/campaign/CoopSession';

import { CampaignRow } from '@/components/campaign/CampaignRow';
import { CoopSessionControls } from '@/components/campaign/coop';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { UnitReadinessReasons } from '@/components/campaign/missionLaunchReadinessPanel';
import {
  computeDamagePercent,
  UnitStateBadges,
} from '@/components/campaign/RosterStateCards';
import { CampaignSharePanelConnected } from '@/components/campaign/share';
import { Badge, Button, EmptyState, PageLayout } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { KindSign } from '@/components/ui/LogKind';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { needsHostSignIn } from '@/stores/campaign/coopSessionActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { BATTLE_RESULT_LABEL } from '@/types/gameplay/BattleResult';

import type {
  CampaignMissionHistoryItem,
  CampaignRosterUnit,
} from './CampaignDashboardPage.types';

import { CoopPreviewLimits } from '../CoopPreviewLimits';
import {
  getMissionResultBadge,
  isAdvanceDayNext,
} from './CampaignDashboardPage.utils';
import {
  dashboardRow,
  dashboardRowAction,
  dashboardRowActionFacts,
  dashboardRowFigures,
  dashboardRowReason,
  dashboardRowValue,
  unitColumns,
} from './CampaignDashboardRow';
import { MissionReason } from './missionReason';

/** Without the colour fade, a button never looks off after it is on again. */
const NO_FADE = '!transition-none';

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
  const dayIsNext = useCampaignPersistenceStore((s) =>
    isAdvanceDayNext(mode, s),
  );
  // On a row of its own the date stays left and the actions right. On a phone
  // the two labels share a line, and the date is level with the buttons.
  return (
    <div className="flex grow flex-wrap items-center justify-between gap-4 max-sm:w-full max-sm:items-stretch max-sm:gap-2">
      <div className="max-sm:flex max-sm:flex-col max-sm:gap-1">
        <p className="text-text-theme-secondary text-sm">Current Date</p>
        <p className="text-text-theme-primary text-card max-sm:flex max-sm:grow max-sm:items-center">
          <time
            dateTime={currentDate.toISOString().slice(0, 10)}
            data-testid="day-advance-current-date"
          >
            {formatCampaignDate(currentDate)}
          </time>
        </p>
      </div>
      <HostOnly to="advance the day">
        <div
          role="group"
          aria-label="Advance Time"
          className="flex flex-wrap items-center gap-2 max-sm:grid max-sm:grid-cols-[repeat(3,max-content)] max-sm:gap-y-1"
        >
          <span
            aria-hidden="true"
            className="text-text-theme-secondary col-span-full text-sm sm:hidden"
          >
            Advance
          </span>
          <Button
            className={NO_FADE}
            variant="secondary"
            onClick={onAdvanceMonth}
            disabled={isAdvancing}
            data-testid="advance-month-btn"
          >
            <AdvanceLabel by="Month" />
          </Button>
          <Button
            className={NO_FADE}
            variant="secondary"
            onClick={onAdvanceWeek}
            disabled={isAdvancing}
            data-testid="advance-week-btn"
          >
            <AdvanceLabel by="Week" />
          </Button>
          <Button
            className={NO_FADE}
            variant={dayIsNext ? 'primary' : 'secondary'}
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

/** Everyone in a session sees the warning. Only its host may ask for grants. */
export function CampaignAccessRow({
  campaignId,
  coopSession,
  hostsSession,
  readOnly,
  children,
}: {
  readonly campaignId: string;
  readonly coopSession?: ICoopSession;
  readonly hostsSession: boolean;
  readonly readOnly: boolean;
  /** Keep the connection above missions, and the solo invitation below the roster. */
  readonly children?: React.ReactNode;
}): React.ReactElement | null {
  const headingId = useId();
  // Read once: moving the controls later would close their open dialog.
  const [controlsLast] = useState(
    () =>
      window.matchMedia?.('(max-width: 639.98px)').matches === true &&
      !needsHostSignIn(getCoopMatchId(coopSession)),
  );
  if (children && !coopSession) return <>{children}</>;
  if (!coopSession && readOnly) return null;
  const hostControls = coopSession && hostsSession && (
    <CoopSessionControls compact coopSession={coopSession} />
  );
  const row = (
    <div className={dashboardRow}>
      <h2 id={headingId} className="text-text-theme-primary text-card">
        Shared Access
      </h2>
      {!coopSession && (
        <>
          <p className={dashboardRowValue}>Local network or this computer</p>
          <div className={dashboardRowAction}>
            <CoopSessionControls compact />
          </div>
        </>
      )}
      {hostControls && !controlsLast && (
        <div className="col-span-full min-w-0 sm:col-span-2 sm:col-start-2 sm:row-start-1">
          {hostControls}
        </div>
      )}
    </div>
  );
  return (
    <section aria-labelledby={headingId}>
      {readOnly || (coopSession && !hostsSession) ? (
        row
      ) : (
        <CampaignSharePanelConnected
          campaignId={campaignId}
          coopMode={coopSession?.mode}
          matchId={getCoopMatchId(coopSession)}
        >
          {row}
        </CampaignSharePanelConnected>
      )}
      {children}
      {hostControls && controlsLast && (
        <div className="mt-6">{hostControls}</div>
      )}
      {coopSession && (
        <CoopPreviewLimits campaignId={campaignId} role={coopSession.mode} />
      )}
    </section>
  );
}

interface CampaignOperationsCardProps {
  /** Guests read the two host-only explanations in the same column. */
  guest: boolean;
  finishedCount: number;
  missions: readonly CampaignMissionHistoryItem[];
  isGenerating: boolean;
  isGenerateDisabled: boolean;
  readinessSummary?: string;
  /** Where to get a unit, while the campaign has none. */
  unitMarketHref?: string;
  onGenerateMission: () => void;
}

/** The battles so far, and the button that makes the next one. */
export function CampaignOperationsCard({
  guest,
  finishedCount,
  missions,
  isGenerating,
  isGenerateDisabled,
  readinessSummary,
  unitMarketHref,
  onGenerateMission,
}: CampaignOperationsCardProps): React.ReactElement {
  const headingId = useId();
  const reasonId = useId();
  return (
    <section className={dashboardRow} aria-labelledby={headingId}>
      <h2 id={headingId} className="text-text-theme-primary text-card">
        Missions
      </h2>
      <div
        className={`${dashboardRowValue} ${guest ? dashboardRowFigures : dashboardRowActionFacts}`}
      >
        <p className="flex items-baseline gap-x-1 whitespace-nowrap">
          <span className="text-text-theme-primary text-card">
            {finishedCount}
          </span>{' '}
          <span className="sr-only">
            {finishedCount === 1 ? 'mission' : 'missions'}{' '}
          </span>
          <span className="capitalize">completed</span>
        </p>
        <div
          className={
            guest
              ? dashboardRowReason
              : 'min-w-0 [overflow-wrap:anywhere] sm:justify-self-end sm:text-right'
          }
        >
          <HostOnly to="generate a mission">
            {readinessSummary && (
              <MissionReason
                id={reasonId}
                words={readinessSummary}
                unitMarketHref={unitMarketHref}
              />
            )}
          </HostOnly>
        </div>
      </div>
      <HostOnly>
        <div className={dashboardRowAction}>
          <Button
            className={NO_FADE}
            fullWidth
            onClick={onGenerateMission}
            disabled={isGenerateDisabled}
            aria-describedby={readinessSummary ? reasonId : undefined}
            data-testid="generate-mission-btn"
          >
            {isGenerating ? 'Generating...' : 'Generate Mission'}
          </Button>
        </div>
      </HostOnly>
      {missions.length > 0 && (
        <ul
          aria-label="Mission history"
          className="col-span-full mt-2 space-y-2"
        >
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
    </section>
  );
}

interface CampaignRosterCardProps {
  /** The force in numbers, with links to the roster pages. */
  counts?: React.ReactNode;
  units: CampaignRosterUnit[];
  readinessByUnitId?: ReadonlyMap<string, IMissionReadinessUnitProjection>;
  /** Where to get a pilot for a unit that nobody on the roster can take. */
  hirePilotHref?: (unit: CampaignRosterUnit) => string | undefined;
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

/**
 * The badges of a unit. A blocked one has its red reason in the same row, so
 * "blocked" is only read out; a badge for damage or a wreck stays.
 */
function RosterUnitState({
  readiness,
  status,
}: Pick<
  React.ComponentProps<typeof UnitStateBadges>,
  'readiness' | 'status'
>): React.ReactElement {
  if (status !== 'blocked')
    return <UnitStateBadges readiness={readiness} status={status} />;
  return (
    <>
      {readiness !== 'Ready' && <UnitStateBadges readiness={readiness} />}
      <span className="sr-only">blocked</span>
    </>
  );
}

export function CampaignRosterCard({
  counts,
  units,
  readinessByUnitId,
  hirePilotHref,
}: CampaignRosterCardProps): React.ReactElement {
  const headingId = useId();
  return (
    <section className={dashboardRow} aria-labelledby={headingId}>
      <h2
        id={headingId}
        className="text-text-theme-primary text-card max-sm:col-span-full"
      >
        Roster
      </h2>
      {counts && <div className={dashboardRowValue}>{counts}</div>}
      {units.length > 0 && (
        <ul
          aria-label="Roster units"
          className={`col-span-full mt-2 grid grid-cols-1 gap-3 ${unitColumns(units.length)}`}
        >
          {units.map((unit) => (
            <CampaignRow
              key={unit.unitId}
              // The state stands on the line of the name, not between the lines.
              inline
              className={`items-start! ${unit.readiness === 'Destroyed' ? 'opacity-50' : ''}`}
              data-testid="roster-unit-card"
              title={unit.unitName}
              actions={
                <RosterUnitState
                  readiness={unit.readiness}
                  status={readinessByUnitId?.get(unit.unitId)?.status}
                />
              }
            >
              <UnitReadinessReasons
                dashboard
                hirePilotHref={hirePilotHref?.(unit)}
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
    </section>
  );
}
