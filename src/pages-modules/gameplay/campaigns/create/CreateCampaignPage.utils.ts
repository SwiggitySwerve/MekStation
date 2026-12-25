import type {
  PilotAssignments,
  SelectedUnit,
} from './CreateCampaignPage.types';

// Domain owner: the server enrollment resolves assignments the same way.
export {
  getAssignedUnitIdForPilot,
  resolvePilotAssignmentsForSubmit,
} from '@/lib/campaign/wizard/wizardEnrollment';

export function createEntityId(prefix: 'unit' | 'pilot'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function removeUnitAssignment(
  assignments: PilotAssignments,
  unitId: string,
): PilotAssignments {
  const next = { ...assignments };
  delete next[unitId];
  return next;
}

export function removePilotAssignments(
  assignments: PilotAssignments,
  pilotId: string,
): PilotAssignments {
  const next: PilotAssignments = {};
  for (const [unitId, assignedPilotId] of Object.entries(assignments)) {
    if (assignedPilotId !== pilotId) {
      next[unitId] = assignedPilotId;
    }
  }
  return next;
}

export function assignPilotToUnit(
  assignments: PilotAssignments,
  unitId: string,
  pilotId: string,
): PilotAssignments {
  const next: PilotAssignments = {};
  for (const [existingUnitId, existingPilotId] of Object.entries(assignments)) {
    if (existingPilotId !== pilotId) {
      next[existingUnitId] = existingPilotId;
    }
  }

  if (pilotId) {
    next[unitId] = pilotId;
  }

  return next;
}

/**
 * Why the chosen units cannot start a campaign on `startDate`, or null. A unit
 * fights from the year it is built, as MekHQ's company generation picks by year
 * (AbstractCompanyGenerator.java:935-943); one without a year is allowed.
 */
export function unitYearProblem(
  units: readonly Pick<SelectedUnit, 'name' | 'year'>[],
  startDate: string,
): string | null {
  const startYear = Number(startDate.slice(0, 4));
  const early = units.find(({ year = 0 }) => year > startYear);
  return early
    ? `${early.name} is not built until ${early.year}, so remove it or choose a later start date.`
    : null;
}
