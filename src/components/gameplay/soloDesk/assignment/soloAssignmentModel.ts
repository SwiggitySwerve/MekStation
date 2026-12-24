/**
 * Choices for seating a pilot, read from the server desk: reserves, and
 * survivors whose own unit is destroyed, who have the trade of the chosen
 * unit. The server rechecks every fact; this only hides choices it would
 * refuse.
 */
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import {
  hasCrewTrade,
  otherTradesNote,
} from '@/lib/campaign/personnel/crewTrade';
import { canTakeSeat } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';

export interface IAssignmentOption {
  readonly value: string;
  readonly label: string;
}

export interface IAssignmentView {
  readonly units: readonly IAssignmentOption[];
  readonly pilots: readonly IAssignmentOption[];
  /** The free people of another trade than the chosen unit's, or null. */
  readonly otherTrades: string | null;
  /** Why no assignment can be proposed now, or null when one can. */
  readonly blocked: string | null;
}

/** `unitId` is the chosen unit; without one, everyone who can crew a unit. */
export function buildAssignmentView(
  desk: ISoloOperationDesk,
  unitId = '',
): IAssignmentView {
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
  const free = desk.pilots.filter(
    (p) =>
      isRosterPilotDeployable(p) &&
      // A hired doctor or technician crews nothing.
      hasCrewTrade(p, undefined) &&
      canTakeSeat(roster, p.pilotId, (id) => lost.has(id)),
  );
  const chosen = desk.units.find((u) => u.unit.unitId === unitId);
  const pilots = free
    .filter((p) => hasCrewTrade(p, chosen?.crewRole))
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
      : free.length === 0
        ? 'No pilot is free to take a unit.'
        : null;
  const otherTrades = chosen
    ? otherTradesNote(free, chosen.unit.unitName, chosen.crewRole)
    : null;
  return { units, pilots, otherTrades, blocked };
}
