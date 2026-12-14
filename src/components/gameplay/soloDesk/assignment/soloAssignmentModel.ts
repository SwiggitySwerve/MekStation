/**
 * Choices for seating a reserve pilot, read from the server desk. The server
 * rechecks every fact; this only hides choices it would refuse.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';

export interface IAssignmentOption {
  readonly value: string;
  readonly label: string;
}

export interface IAssignmentView {
  readonly units: readonly IAssignmentOption[];
  readonly reserves: readonly IAssignmentOption[];
  /** Why no assignment can be proposed now, or null when one can. */
  readonly blocked: string | null;
}

export function buildAssignmentView(desk: ISoloOperationDesk): IAssignmentView {
  const names = new Map(desk.pilots.map((p) => [p.pilotId, p.pilotName]));
  const seated = new Set(
    desk.units.flatMap((u) => (u.unit.pilotId ? [u.unit.pilotId] : [])),
  );
  const units = desk.units.map(({ unit }) => ({
    value: unit.unitId,
    label: `${unit.unitName} · ${
      unit.pilotId ? (names.get(unit.pilotId) ?? 'Unknown pilot') : 'No pilot'
    }`,
  }));
  const reserves = desk.pilots
    .filter(
      (p) =>
        !seated.has(p.pilotId) &&
        p.assignedUnitId === undefined &&
        isRosterPilotDeployable(p),
    )
    .map((p) => ({ value: p.pilotId, label: p.pilotName }));
  const pending =
    desk.operation !== null ||
    desk.missions.some((m) => m.result === 'pending');
  const blocked = pending
    ? 'Finish the current operation before changing pilots.'
    : units.length === 0
      ? 'No units on the roster.'
      : reserves.length === 0
        ? 'No deployable reserve pilots.'
        : null;
  return { units, reserves, blocked };
}
