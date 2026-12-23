/**
 * Who sits in which unit. A seat is the unit's `pilotId` mirrored by the
 * pilot's `assignedUnitId`; both sides always change together here. A pilot's
 * cached `unitRef` describes the unit, so it leaves with the seat.
 */
interface ISeatUnit {
  readonly unitId: string;
  readonly pilotId?: string;
}

interface ISeatPilot {
  readonly pilotId: string;
  readonly assignedUnitId?: string;
  readonly unitRef?: string;
}

export interface ISeatRoster<U extends ISeatUnit, P extends ISeatPilot> {
  readonly units: readonly U[];
  readonly pilots: readonly P[];
}

function withoutSeat<P extends ISeatPilot>(pilot: P): P {
  const { assignedUnitId: _unit, unitRef: _design, ...rest } = pilot;
  return rest as P;
}

/**
 * Whether the pilot can take a unit without leaving a working one: they have
 * no seat, or `isDestroyed` says the unit they sat in is lost.
 */
export function canTakeSeat(
  roster: ISeatRoster<ISeatUnit, ISeatPilot>,
  pilotId: string,
  isDestroyed: (unitId: string) => boolean,
): boolean {
  const seats = new Set(
    roster.units
      .filter((unit) => unit.pilotId === pilotId)
      .map((unit) => unit.unitId),
  );
  const own = roster.pilots.find((pilot) => pilot.pilotId === pilotId);
  if (own?.assignedUnitId !== undefined) seats.add(own.assignedUnitId);
  return Array.from(seats).every(isDestroyed);
}

/** The pilot stays on the roster without a unit. */
export function unseatPilot<U extends ISeatUnit, P extends ISeatPilot>(
  roster: ISeatRoster<U, P>,
  pilotId: string,
): { units: U[]; pilots: P[] } {
  return {
    units: roster.units.map((unit) => {
      if (unit.pilotId !== pilotId) return unit;
      const { pilotId: _pilot, ...rest } = unit;
      return rest as U;
    }),
    pilots: roster.pilots.map((pilot) =>
      pilot.pilotId === pilotId ? withoutSeat(pilot) : pilot,
    ),
  };
}

/**
 * The pilot leaves any unit they had, a lost one included, and takes this one.
 * Whoever held it stays on the roster without a unit.
 */
export function seatPilot<U extends ISeatUnit, P extends ISeatPilot>(
  roster: ISeatRoster<U, P>,
  unitId: string,
  pilotId: string,
): { units: U[]; pilots: P[] } {
  const free = unseatPilot(roster, pilotId);
  return {
    units: free.units.map((unit) =>
      unit.unitId === unitId ? { ...unit, pilotId } : unit,
    ),
    pilots: free.pilots.map((pilot) => {
      if (pilot.pilotId === pilotId)
        return { ...pilot, assignedUnitId: unitId };
      return pilot.assignedUnitId === unitId ? withoutSeat(pilot) : pilot;
    }),
  };
}
