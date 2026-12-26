/**
 * RosterStateCards
 *
 * Shared roster display helpers: the readiness colour and badges, the pilot
 * status badge colour, and the damage percentage of a unit's canonical combat
 * state against its `IUnitMaxState` companion.
 */
import React from 'react';

import type { MissionReadinessUnitStatus } from '@/lib/campaign/readiness/selectUnitReadiness';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { readinessStatusVariant } from '@/components/campaign/missionLaunchReadinessPanel';
import { Badge } from '@/components/ui';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

// =============================================================================
// Status Helpers
// =============================================================================

/** The one colour of each readiness value, for every screen that shows it. */
export function readinessVariant(
  readiness: IRosterUnitProjection['readiness'],
): 'success' | 'warning' | 'red' {
  if (readiness === 'Ready') return 'success';
  return readiness === 'Damaged' ? 'warning' : 'red';
}

/**
 * A unit's condition and whether it can go out. An undamaged unit that cannot,
 * or that has open work, is not called "Ready": the second badge says it all.
 */
export function UnitStateBadges({
  readiness,
  status,
  statusTestId,
}: {
  readonly readiness: IRosterUnitProjection['readiness'];
  /** Absent where nothing checks deployment. */
  readonly status?: MissionReadinessUnitStatus;
  readonly statusTestId?: string;
}): React.ReactElement {
  const free = status === undefined || status === 'eligible';
  return (
    <>
      {(free || readiness !== 'Ready') && (
        <Badge variant={readinessVariant(readiness)} size="sm">
          {readiness}
        </Badge>
      )}
      {!free && (
        <Badge
          variant={readinessStatusVariant(status)}
          size="sm"
          className="capitalize"
          data-testid={statusTestId}
        >
          {status}
        </Badge>
      )}
    </>
  );
}

export function getPilotStatusStyles(status: CampaignPilotStatus): {
  badge: 'success' | 'warning' | 'info' | 'red' | 'muted';
} {
  switch (status) {
    case CampaignPilotStatus.Active:
      return { badge: 'success' };
    case CampaignPilotStatus.Wounded:
      return { badge: 'warning' };
    case CampaignPilotStatus.Critical:
    case CampaignPilotStatus.KIA:
      return { badge: 'red' };
    case CampaignPilotStatus.OnLeave:
    case CampaignPilotStatus.MIA:
      return { badge: 'info' };
    default:
      return { badge: 'muted' };
  }
}

/**
 * Diff current armor + structure against the unit's construction maxima.
 *
 * Sums the points named by the max-state and the points still present,
 * so one percentage covers both armor and internal structure. Locations
 * absent from the max-state are skipped — the repair-queue builder
 * treats an unknown maximum the same way (`buildTicketsFromUnitState`)
 * rather than inventing one. A max-state with no positive points is
 * "unknown", not "0% damaged", so it returns `null`.
 */
export function computeDamagePercent(
  combatState: IUnitCombatState,
  maxState: IUnitMaxState,
): number | null {
  let maxPoints = 0;
  let lostPoints = 0;
  // A limb that was blown off keeps its points, but the unit is without it.
  const held = (points: Record<string, number>, location: string) =>
    combatState.destroyedLocations.includes(location.replace(/_rear$/, ''))
      ? 0
      : points[location];

  for (const [location, max] of Object.entries(maxState.maxArmorPerLocation)) {
    if (max <= 0) continue;
    const current = held(combatState.currentArmorPerLocation, location) ?? max;
    maxPoints += max;
    lostPoints += Math.min(max, Math.max(0, max - current));
  }

  for (const [location, max] of Object.entries(
    maxState.maxStructurePerLocation,
  )) {
    if (max <= 0) continue;
    const current =
      held(combatState.currentStructurePerLocation, location) ?? max;
    maxPoints += max;
    lostPoints += Math.min(max, Math.max(0, max - current));
  }

  if (maxPoints <= 0) return null;
  return Math.round((lostPoints / maxPoints) * 100);
}
