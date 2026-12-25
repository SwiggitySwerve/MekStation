import Link from 'next/link';
import React from 'react';

import type {
  IMissionReadinessReason,
  IMissionReadinessProjection,
  IMissionReadinessUnitProjection,
} from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ArrivalOf } from '@/lib/campaign/readiness/useMissionArrivals';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact } from '@/components/campaign/CampaignRow';
import { ReadinessReasonText } from '@/components/campaign/ReadinessReasonText';
import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { Badge, buttonClasses, Checkbox, LoadingState } from '@/components/ui';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';
import { MISSION_UNIT_LIMIT } from '@/lib/campaign/readiness/missionReadinessProjection';
import { isBattleMechReference } from '@/types/unit/UnitIndex';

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
): 'success' | 'warning' | 'red' {
  if (!projection.canLaunch) return 'red';
  return projection.warnings.length > 0 ? 'warning' : 'success';
}

function launchReadinessGlyph(
  projection: IMissionReadinessProjection,
): AppIconName {
  if (!projection.canLaunch) return 'close';
  return projection.warnings.length === 0 ? 'check' : 'warning';
}

function launchReadinessLabel(projection: IMissionReadinessProjection): string {
  if (!projection.canLaunch) return 'Launch blocked';
  if (projection.warnings.length === 0) return 'Launch ready';
  return `Ready with warnings (${projection.warnings.length})`;
}

/** When a unit is at the battle, in words. */
export function arrivalWords(arrival: ReturnType<ArrivalOf>): string {
  if (arrival === 'start') return 'on the Map';
  if (arrival === 'later') return 'Later';
  return `on Turn ${arrival.turn}${arrival.delayed ? ' (Delayed)' : ''}`;
}

/** Said of a unit that comes after the battle's last turn. */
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
        message={`Arrives on turn ${arrival.turn}${arrival.delayed ? ' because its force is delayed' : ''}, the battle ends on turn ${arrival.battleEnds}.`}
      />
    </p>
  );
}

/** Shared reason and remediation display for campaign readiness surfaces. */
export function UnitReadinessReasons({
  unitId,
  reasons,
  actionTestId,
}: {
  readonly unitId: string;
  readonly reasons: readonly IMissionReadinessReason[];
  readonly actionTestId?: (reason: IMissionReadinessReason) => string;
}): React.ReactElement | null {
  return reasons.length > 0 ? (
    <ul className="mt-2 space-y-1">
      {reasons.map((reason) => (
        <li
          key={`${unitId}-${reason.code}`}
          // Blockers announce (alert); warnings inform (status) —
          // and both carry the severity glyph so the message
          // never reads through color alone.
          role={reason.severity === 'blocker' ? 'alert' : 'status'}
          className="flex flex-wrap items-center gap-2 text-xs"
        >
          <ReadinessReasonText {...reason} />
          {reason.actionHref ? (
            <Link
              prefetch={false}
              href={reason.actionHref}
              className="text-accent hover:text-accent/80 font-semibold underline underline-offset-2"
              data-testid={
                actionTestId?.(reason) ??
                `mission-readiness-action-${unitId}-${reason.code}`
              }
            >
              {reason.actionLabel ?? 'Resolve'}
            </Link>
          ) : null}
        </li>
      ))}
    </ul>
  ) : null;
}

export function MissionReadinessPanel({
  arrivalOf,
  battleRules,
  buildCustomizeHref,
  projection,
  onToggleUnit,
}: {
  /** Absent when everybody starts on the map. */
  readonly arrivalOf?: ArrivalOf;
  /** Resolved from the campaign's committed selection, never a draft. Public
   * campaigns have none today, so their launch records no rules. */
  readonly battleRules?: RecordedHouseRules;
  readonly buildCustomizeHref?: (unitId: string) => string;
  readonly projection: IMissionReadinessProjection;
  readonly onToggleUnit: (unitId: string) => void;
}): React.ReactElement {
  if (projection.loading) {
    return <LoadingState message="Loading readiness..." />;
  }
  return (
    <CampaignPanel
      title="Mission Readiness"
      data-testid="mission-readiness-panel"
      note={`${projection.missionName}: ${projection.selectedUnits.length} selected, ${MISSION_UNIT_LIMIT} at most / ${projection.units.length} available`}
      actions={
        <Badge
          variant={launchReadinessVariant(projection)}
          data-testid="mission-readiness-status"
        >
          <AppIcon
            name={launchReadinessGlyph(projection)}
            size="inline"
            aria-hidden="true"
          />
          {launchReadinessLabel(projection)}
        </Badge>
      }
    >
      <div className="grid gap-3 md:grid-cols-2">
        {projection.units.map((unitProjection) => {
          const unit = unitProjection.unit;
          return (
            <div
              key={unit.unitId}
              className="border-border-theme-subtle bg-surface-deep rounded-lg border p-3"
              data-testid={`mission-readiness-unit-${unit.unitId}`}
            >
              <Checkbox
                checked={unitProjection.selected}
                disabled={unitProjection.status === 'blocked'}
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
                          {arrivalOf(unit.unitId) === 'start'
                            ? 'Starts'
                            : 'Arrives'}{' '}
                          {arrivalWords(arrivalOf(unit.unitId))}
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
          className="mt-3 rounded border border-rose-700/60 bg-rose-950/30 p-3"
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
        {projection.launchConsequences.map((consequence) => (
          <li key={consequence}>{consequence}</li>
        ))}
      </ul>

      <div className="mt-4">
        <BattleRulesSummary
          title="Battle rules for this mission"
          rules={battleRules}
        />
      </div>
    </CampaignPanel>
  );
}
