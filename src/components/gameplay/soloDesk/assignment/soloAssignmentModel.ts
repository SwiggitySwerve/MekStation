/**
 * Choices for seating a pilot, read from the server desk: reserves, and
 * survivors whose own unit is destroyed. The server rechecks every fact; this only hides choices it would refuse.
 */
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { canTakeSeat } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import { isCombatRole } from '@/types/campaign/enums/CampaignPersonnelRole';

export interface IAssignmentOption {
  readonly value: string;
  readonly label: string;
}

export interface IAssignmentView {
  readonly units: readonly IAssignmentOption[];
  readonly pilots: readonly IAssignmentOption[];
  /** Why no assignment can be proposed now, or null when one can. */
  readonly blocked: string | null;
}

export function buildAssignmentView(desk: ISoloOperationDesk): IAssignmentView {
  const names = new Map(desk.pilots.map((p) => [p.pilotId, p.pilotName]));
  const lost = new Map(
    desk.units
      .filter((u) => u.readiness === 'Destroyed')
      .map((u) => [u.unit.unitId, u.unit.unitName]),
  );
  const roster = { units: desk.units.map((u) => u.unit), pilots: desk.pilots };
  const units = roster.units
    .filter((unit) => !lost.has(unit.unitId))
    .map((unit) => ({
      value: unit.unitId,
      label: `${unit.unitName} · ${
        unit.pilotId ? (names.get(unit.pilotId) ?? 'Unknown pilot') : 'No pilot'
      }`,
    }));
  const pilots = desk.pilots
    .filter(
      (p) =>
        isRosterPilotDeployable(p) &&
        // A hired doctor or technician crews nothing.
        (!p.primaryRole || isCombatRole(p.primaryRole)) &&
        canTakeSeat(roster, p.pilotId, (unitId) => lost.has(unitId)),
    )
    .map((p) => {
      const own = roster.units.find((unit) => unit.pilotId === p.pilotId);
      const wreck = own && lost.get(own.unitId);
      return {
        value: p.pilotId,
        label: wreck ? `${p.pilotName} · ${wreck} Destroyed` : p.pilotName,
      };
    });
  const pending =
    desk.operation !== null ||
    desk.missions.some((m) => m.result === 'pending');
  const blocked = pending
    ? 'Finish the current operation before changing pilots.'
    : units.length === 0
      ? 'No working units on the roster.'
      : pilots.length === 0
        ? 'No pilot is free to take a unit.'
        : null;
  return { units, pilots, blocked };
}
