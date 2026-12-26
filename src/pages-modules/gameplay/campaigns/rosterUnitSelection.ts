/** Choosing the units that are sent to a battle; needs no battle code. */
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';

export function nextRosterUnitSelection(
  selected: readonly string[],
  unitId: string,
): readonly string[] {
  return selected.includes(unitId)
    ? selected.filter((candidate) => candidate !== unitId)
    : [...selected, unitId];
}

/** Why the selection cannot be sent, or an empty string when it can. */
export function settlementRefusal(
  projection: IMissionReadinessProjection,
  forceName = 'the assigned force',
): string {
  if (projection.canLaunch) return '';
  if (
    projection.selectedUnits.length === 0 &&
    projection.blockedUnitIds.length === projection.units.length
  )
    return `Nobody in ${forceName} can deploy.`;
  return projection.unresolvedBlockers
    .map(({ subjectId, message }) => {
      const blocked = projection.units.find(
        ({ unit }) => unit.unitId === subjectId,
      );
      return blocked ? `${blocked.unit.unitName}: ${message}` : message;
    })
    .join(' ');
}
