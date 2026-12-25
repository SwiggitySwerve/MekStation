/**
 * Choices for seating a pilot, read from the server desk: reserves, and
 * survivors whose own unit is destroyed, who have the trade of the chosen
 * unit, while it has room. The server rechecks every fact; this only hides choices it would
 * refuse.
 */
import type { CrewTrades } from '@/lib/campaign/personnel/vesselCrew';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import {
  hasCrewTrade,
  otherTradesNote,
} from '@/lib/campaign/personnel/crewTrade';
import { canTakeSeat, crewOf } from '@/lib/campaign/personnel/pilotSeats';
import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import {
  emptySeatNote,
  emptySeats,
  hasNamedSeats,
  seatCount,
  seatFor,
  seatName,
  seatSwap,
  seatTrade,
} from '@/lib/campaign/personnel/vehicleCrew';

export interface IAssignmentOption {
  readonly value: string;
  readonly label: string;
}

export interface IAssignmentView {
  readonly units: readonly IAssignmentOption[];
  readonly pilots: readonly IAssignmentOption[];
  /** "2 of 4 Seats Taken" for a chosen vehicle. */
  readonly seats?: string;
  /**
   * The people of the chosen unit when it has more than one aboard, or is a
   * 'Mech or small craft with several seats, whose seats are named.
   */
  readonly aboard: readonly (IAssignmentOption & {
    readonly seat?: string;
    /** The swap offered to this person; none for whoever drives. */
    readonly swap?: ReturnType<typeof seatSwap>;
  })[];
  /** The named seats nobody holds, and what that means. */
  readonly emptySeats: readonly string[];
  readonly emptySeatNote: string;
  /** What assigning someone to the chosen unit does. */
  readonly seat: ReturnType<typeof seatFor>;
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
  const nameOf = (id: string) => names.get(id) ?? 'Unknown pilot';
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
      label: `${unit.unitName} · ${unit.pilotId ? nameOf(unit.pilotId) : 'No pilot'}`,
    }));
  const free = desk.pilots.filter(
    (p) =>
      isRosterPilotDeployable(p) &&
      // A hired doctor or technician crews nothing.
      hasCrewTrade(p, undefined) &&
      canTakeSeat(roster, p.pilotId, (id) => lost.has(id)),
  );
  const chosen = desk.units.find((u) => u.unit.unitId === unitId);
  const driver = desk.pilots.find((p) => p.pilotId === chosen?.unit.pilotId);
  const seat = chosen ? seatFor(chosen.unit, driver, chosen) : 'drive';
  const crew = (chosen ? crewOf(chosen.unit) : []).map(
    (id): CrewTrades & { readonly pilotId: string } =>
      desk.pilots.find((p) => p.pilotId === id) ?? { pilotId: id },
  );
  const trade = chosen && seatTrade(chosen.unit, chosen, desk.pilots);
  const pilots = free
    .filter((p) => seat !== 'full' && hasCrewTrade(p, trade))
    .map((p) => {
      const own = roster.units.find((unit) => crewOf(unit).includes(p.pilotId));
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
      : free.length === 0 && !roster.units.some((unit) => crewOf(unit)[1])
        ? 'No pilot is free to take a unit.'
        : null;
  const otherTrades = chosen
    ? otherTradesNote(free, chosen.unit.unitName, trade)
    : null;
  const named = hasNamedSeats(chosen);
  const aboard =
    crew.length > 1 || named
      ? crew.map(({ pilotId }, place) => ({
          value: pilotId,
          label: nameOf(pilotId),
          ...(named && { seat: seatName(chosen, place, crew) }),
          swap: chosen && seatSwap(chosen.unit, chosen, place),
        }))
      : [];
  const seats = chosen && seatCount(chosen.unit, chosen);
  return {
    units,
    pilots,
    seats,
    aboard,
    emptySeats: emptySeats(chosen, crew),
    emptySeatNote: emptySeatNote(chosen),
    seat,
    otherTrades,
    blocked,
  };
}
