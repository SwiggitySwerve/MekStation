import Link from 'next/link';
import React from 'react';

import type {
  IMissionReadinessReason,
  IMissionReadinessProjection,
  IMissionReadinessUnitProjection,
} from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { ReadinessReasonText } from '@/components/campaign/ReadinessReasonText';
import { Badge, buttonClasses, Checkbox, LoadingState } from '@/components/ui';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { MISSION_UNIT_LIMIT } from '@/lib/campaign/readiness/missionReadinessProjection';
import { isBattleMechReference } from '@/types/unit/UnitIndex';
import { plural } from '@/utils/formatting/plural';

export function readinessStatusVariant(
  status: IMissionReadinessUnitProjection['status'],
): 'success' | 'warning' | 'red' {
  if (status === 'eligible') return 'success';
  if (status === 'risky') return 'warning';
  return 'red';
}

// Severity glyph shared with the starmap annotation convention (doctrine
// AMBIENT-CHROME rule): status never reads through color alone.
function readinessStatusGlyph(
  status: IMissionReadinessUnitProjection['status'],
): AppIconName {
  if (status === 'eligible') return 'check';
  if (status === 'risky') return 'warning';
  return 'close';
}

function launchReadinessVariant(
  projection: IMissionReadinessProjection,
  waitingForMap: boolean,
): 'success' | 'warning' | 'red' | 'muted' {
  if (!projection.canLaunch) return 'red';
  if (waitingForMap) return 'muted';
  return projection.warnings.length > 0 ? 'warning' : 'success';
}

function launchReadinessGlyph(
  projection: IMissionReadinessProjection,
  waitingForMap: boolean,
): AppIconName {
  if (!projection.canLaunch) return 'close';
  if (waitingForMap) return 'clock';
  return projection.warnings.length === 0 ? 'check' : 'warning';
}

function launchReadinessLabel(
  projection: IMissionReadinessProjection,
  waitingForMap: boolean,
): string {
  if (!projection.canLaunch) return 'Launch blocked';
  if (waitingForMap) return 'Waiting for the map';
  if (projection.warnings.length === 0) return 'Launch ready';
  return `Ready with warnings (${projection.warnings.length})`;
}

/** When a unit is at the battle, in words. */
export function arrivalWords(arrival: ReturnType<ArrivalOf>): string {
  if (arrival === 'start') return 'on the Map';
  if (arrival === 'later') return 'Later';
  if (arrival === 'turnedBack') return 'Turned Back';
  if (arrival === 'caught') return 'Caught';
  const when = arrival.turn > 1 ? `on Turn ${arrival.turn}` : 'on the Map';
  if (arrival.open) return `${when} if on Time`;
  return arrival.delayed ? `${when} (Late)` : when;
}

/** The same after a verb, for one unit. */
function arrivalFact(arrival: ReturnType<ArrivalOf>): string {
  const words = arrivalWords(arrival);
  if (arrival === 'turnedBack' || arrival === 'caught') return words;
  const starts =
    arrival === 'start' || (typeof arrival === 'object' && arrival.turn === 1);
  return `${starts ? 'Starts' : 'Arrives'} ${words}`;
}

/** Whether a unit comes after the battle's last turn. */
export const missesBattle = (
  arrival: ReturnType<ArrivalOf> | undefined,
): boolean => typeof arrival === 'object' && arrival.battleEnds !== undefined;

/** The warning such a unit carries. */
function MissedBattle({
  arrival,
  unitId,
}: {
  readonly arrival: ReturnType<ArrivalOf> | undefined;
  readonly unitId: string;
}): React.ReactElement | null {
  if (typeof arrival !== 'object' || arrival.battleEnds === undefined)
    return null;
  return (
    <p className="mt-2" role="status" data-testid={`mission-missed-${unitId}`}>
      <ReadinessReasonText
        severity="warning"
        message={`Too late: the battle ends on turn ${arrival.battleEnds}.`}
      />
    </p>
  );
}

/** Shared reason and remediation display for campaign readiness surfaces. */
export function UnitReadinessReasons({
  unitId,
  reasons,
  actionTestId,
  dashboard = false,
  hirePilotHref,
}: {
  readonly unitId: string;
  readonly reasons: readonly IMissionReadinessReason[];
  /** Use the dashboard’s short reasons and buttons, respecting the player’s role. */
  readonly dashboard?: boolean;
  /** Where the dashboard sends a unit that nobody on the roster can take. */
  readonly hirePilotHref?: string;
  readonly actionTestId?: (reason: IMissionReadinessReason) => string;
}): React.ReactElement | null {
  // Nobody can be assigned to a wreck: its repair stands beside this reason.
  const wreck = reasons.some(({ code }) => code === 'unit_destroyed');
  return reasons.length > 0 ? (
    <ul className={dashboard ? 'mt-1 space-y-1' : 'mt-2 space-y-1'}>
      {reasons.map((reason, index) => {
        const assign = dashboard && reason.code === 'pilot_unassigned';
        const hireHref = assign ? hirePilotHref : undefined;
        // Two reasons can lead to one place: the last of them has the button.
        const again =
          dashboard &&
          reasons
            .slice(index + 1)
            .some(({ actionHref }) => actionHref === reason.actionHref);
        const action = reason.actionHref && !again && (
          <Link
            prefetch={false}
            href={hireHref ?? reason.actionHref}
            className={
              dashboard
                ? buttonClasses('secondary')
                : 'text-accent hover:text-accent/80 font-semibold underline underline-offset-2'
            }
            data-testid={
              actionTestId?.(reason) ??
              `mission-readiness-action-${unitId}-${reason.code}`
            }
          >
            {hireHref ? 'Hire Pilot' : (reason.actionLabel ?? 'Resolve')}
          </Link>
        );
        return (
          <li
            key={`${unitId}-${reason.code}`}
            role={reason.severity === 'blocker' ? 'alert' : 'status'}
            className={`flex flex-wrap items-center ${dashboard ? 'gap-x-3 gap-y-1 [&>span]:text-sm' : 'gap-2 text-xs'}`}
          >
            <ReadinessReasonText
              severity={reason.severity}
              message={assign ? 'No pilot assigned.' : reason.message}
            />
            {assign ? <HostOnly>{!wreck && action}</HostOnly> : action}
          </li>
        );
      })}
    </ul>
  ) : null;
}

export function MissionReadinessPanel({
  arrivalOf,
  buildCustomizeHref,
  projection,
  waitingForMap = false,
  onToggleUnit,
}: {
  /** Absent when everybody starts on the map. */
  readonly arrivalOf?: ArrivalOf;
  readonly buildCustomizeHref?: (unitId: string) => string;
  readonly projection: IMissionReadinessProjection;
  /** The launch waits until the map it is fought on is made. */
  readonly waitingForMap?: boolean;
  readonly onToggleUnit: (unitId: string) => void;
}): React.ReactElement {
  if (projection.loading) {
    return <LoadingState message="Loading readiness..." />;
  }
  const tooLate = projection.selectedRosterUnitIds.filter((unitId) =>
    missesBattle(arrivalOf?.(unitId)),
  ).length;
  return (
    <CampaignPanel
      title="Mission Readiness"
      data-testid="mission-readiness-panel"
      note={`${projection.missionName}: ${projection.selectedUnits.length} selected, ${MISSION_UNIT_LIMIT} at most / ${projection.units.length} available`}
      actions={
        <Badge
          variant={launchReadinessVariant(projection, waitingForMap)}
          data-testid="mission-readiness-status"
        >
          <AppIcon
            name={launchReadinessGlyph(projection, waitingForMap)}
            size="inline"
            aria-hidden="true"
          />
          {launchReadinessLabel(projection, waitingForMap)}
        </Badge>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        {projection.units.map((unitProjection) => {
          const unit = unitProjection.unit;
          return (
            <div
              key={unit.unitId}
              className="border-edge-box bg-surface-deep rounded-control border p-3"
              data-testid={`mission-readiness-unit-${unit.unitId}`}
            >
              <Checkbox
                checked={unitProjection.selected}
                disabled={
                  unitProjection.status === 'blocked' ||
                  unitProjection.committed
                }
                onChange={() => onToggleUnit(unit.unitId)}
                aria-label={`Deploy ${unit.unitName}`}
                label={
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-text-theme-primary truncate font-semibold">
                        {unit.unitName}
                      </span>
                      <Badge
                        variant={readinessStatusVariant(unitProjection.status)}
                        size="sm"
                        className="capitalize"
                      >
                        <AppIcon
                          name={readinessStatusGlyph(unitProjection.status)}
                          size="inline"
                          aria-hidden="true"
                        />
                        {unitProjection.status}
                      </Badge>
                    </span>
                    <span className="text-text-theme-secondary mt-1 flex flex-wrap items-center gap-x-3 text-xs">
                      {unit.chassisVariant !== unit.unitName && (
                        <span>{unit.chassisVariant}</span>
                      )}
                      <CampaignFact icon="pilot" word="Pilot">
                        {unitProjection.pilotName ??
                          (unit.pilotId ? 'Unknown Pilot' : 'Unassigned')}
                      </CampaignFact>
                      <CampaignFact icon="equipment" word="Repairs">
                        {unitProjection.repairTicketCount}
                      </CampaignFact>
                      {arrivalOf && (
                        <CampaignFact
                          icon="clock"
                          word="Arrival"
                          data-testid={`mission-arrival-${unit.unitId}`}
                        >
                          {arrivalFact(arrivalOf(unit.unitId))}
                          {unitProjection.committed && ', Already Sent'}
                        </CampaignFact>
                      )}
                    </span>
                  </span>
                }
              />
              {/* Outside the label, which is dimmed for a blocked unit. */}
              <div className="pl-6">
                <UnitReadinessReasons
                  unitId={unit.unitId}
                  reasons={unitProjection.reasons}
                />
                <MissedBattle
                  arrival={arrivalOf?.(unit.unitId)}
                  unitId={unit.unitId}
                />
                {buildCustomizeHref && isBattleMechReference(unit.unitRef) ? (
                  <a
                    href={buildCustomizeHref(unit.unitId)}
                    className={`${buttonClasses('secondary')} mt-2`}
                    data-testid={`mission-readiness-customize-${unit.unitId}`}
                  >
                    Open Refit Editor
                  </a>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {projection.unresolvedBlockers.length > 0 ? (
        <div
          className="rounded-control mt-3 border border-rose-700/60 bg-rose-950/30 p-3"
          data-testid="mission-readiness-blockers"
        >
          <p className="text-sm font-semibold text-rose-200">
            Resolve Before Launch
          </p>
          <ul className="mt-2 space-y-1">
            {projection.unresolvedBlockers.map((reason, index) => (
              <li
                key={`${reason.code}-${reason.subjectId ?? index}`}
                className="text-sm text-rose-100"
              >
                {reason.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ul
        className="text-text-theme-secondary mt-3 grid gap-1 text-xs md:grid-cols-3"
        data-testid="mission-readiness-consequences"
      >
        <li>
          Deploy {plural(projection.selectedUnits.length, 'selected unit')}
        </li>
        <li>{plural(projection.warnings.length + tooLate, 'warning')}</li>
        <li>
          {!projection.canLaunch
            ? 'Launch blocked until blockers clear'
            : waitingForMap
              ? 'Waiting for the map'
              : 'Ready to launch'}
        </li>
      </ul>
    </CampaignPanel>
  );
}
