/**
 * Who sits in which unit. A unit names its driver or pilot in `pilotId` and the
 * others aboard in `crewIds`; each of them has `assignedUnitId` of that unit. Both
 * sides always change together here. A pilot's cached `unitRef` describes the
 * unit, so it leaves with the seat.
 */
interface ISeatUnit {
  readonly unitId: string;
  readonly pilotId?: string;
  readonly crewIds?: readonly string[];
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

/** Everybody seated in the unit, the driver first. */
export function crewOf(unit: Pick<ISeatUnit, 'pilotId' | 'crewIds'>): string[] {
  return [...(unit.pilotId ? [unit.pilotId] : []), ...(unit.crewIds ?? [])];
}

/** The unit with these people aboard, the first of them driving. */
function withCrew<U extends ISeatUnit>(
  unit: U,
  [pilotId, ...crewIds]: readonly string[],
): U {
  const { pilotId: _driver, crewIds: _others, ...rest } = unit;
  return {
    ...rest,
    ...(pilotId !== undefined && { pilotId }),
    ...(crewIds.length > 0 && { crewIds }),
  } as U;
}

/** The unit without this person; the next of its crew moves up to drive. */
function without<U extends ISeatUnit>(unit: U, pilotId: string): U {
  const crew = crewOf(unit);
  return crew.includes(pilotId)
    ? withCrew(
        unit,
        crew.filter((id) => id !== pilotId),
      )
    : unit;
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
      .filter((unit) => crewOf(unit).includes(pilotId))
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
    units: roster.units.map((unit) => without(unit, pilotId)),
    pilots: roster.pilots.map((pilot) =>
      pilot.pilotId === pilotId ? withoutSeat(pilot) : pilot,
    ),
  };
}

/**
 * The pilot leaves any unit they had, a lost one included, and drives this
 * one. Whoever drove it stays on the roster without a unit; its other crew
 * stay.
 */
export function seatPilot<U extends ISeatUnit, P extends ISeatPilot>(
  roster: ISeatRoster<U, P>,
  unitId: string,
  pilotId: string,
): { units: U[]; pilots: P[] } {
  const others = (
    roster.units.find((unit) => unit.unitId === unitId)?.crewIds ?? []
  ).filter((id) => id !== pilotId);
  return {
    units: roster.units.map((unit) =>
      unit.unitId === unitId
        ? withCrew(unit, [pilotId, ...others])
        : without(unit, pilotId),
    ),
    pilots: roster.pilots.map((pilot) => {
      if (pilot.pilotId === pilotId)
        return { ...withoutSeat(pilot), assignedUnitId: unitId };
      return pilot.assignedUnitId === unitId && !others.includes(pilot.pilotId)
        ? withoutSeat(pilot)
        : pilot;
    }),
  };
}

/**
 * The person leaves any unit they had and joins this one's crew, or drives it
 * when nobody does.
 */
export function joinCrew<U extends ISeatUnit, P extends ISeatPilot>(
  roster: ISeatRoster<U, P>,
  unitId: string,
  pilotId: string,
): { units: U[]; pilots: P[] } {
  const driver = roster.units.find((unit) => unit.unitId === unitId)?.pilotId;
  if (driver === undefined || driver === pilotId)
    return seatPilot(roster, unitId, pilotId);
  const free = unseatPilot(roster, pilotId);
  return {
    units: free.units.map((unit) =>
      unit.unitId === unitId
        ? { ...unit, crewIds: [...(unit.crewIds ?? []), pilotId] }
        : unit,
    ),
    pilots: free.pilots.map((pilot) =>
      pilot.pilotId === pilotId ? { ...pilot, assignedUnitId: unitId } : pilot,
    ),
  };
}

/** Whether these are the people aboard the unit, in any order. */
export function isCrewOf(
  unit: Pick<ISeatUnit, 'pilotId' | 'crewIds'>,
  people: readonly string[],
): boolean {
  const aboard = crewOf(unit);
  return (
    people.length === aboard.length &&
    aboard.every((pilotId) => people.includes(pilotId))
  );
}

/**
 * The units after the people aboard one of them took other seats, the first of
 * them driving. Nothing changes when they are not its crew.
 */
export function reseatCrew<U extends ISeatUnit>(
  units: readonly U[],
  unitId: string,
  crew: readonly string[],
): U[] {
  return units.map((unit) =>
    unit.unitId === unitId && isCrewOf(unit, crew)
      ? withCrew(unit, crew)
      : unit,
  );
}

/**
 * Takes the people `isGone` names out of every unit that has more than its
 * driver aboard, moving the next one up. A lone driver keeps the seat, and so
 * does the driver of a crew that is gone altogether. The same roster comes
 * back when nobody leaves.
 */
export function withoutGoneCrew<U extends ISeatUnit, P extends ISeatPilot>(
  roster: ISeatRoster<U, P>,
  isGone: (pilot: P) => boolean,
): ISeatRoster<U, P> {
  const gone = roster.units.flatMap((unit) => {
    if (!unit.crewIds?.length) return [];
    const left = crewOf(unit).filter((id) => {
      const pilot = roster.pilots.find((entry) => entry.pilotId === id);
      return pilot !== undefined && isGone(pilot);
    });
    return left.length === crewOf(unit).length
      ? left.filter((id) => id !== unit.pilotId)
      : left;
  });
  return gone.reduce(unseatPilot<U, P>, roster);
}

/** The roster without the unit; undefined when it is not on it. */
export function rosterWithoutUnit<U extends ISeatUnit, P extends ISeatPilot>(
  roster: ISeatRoster<U, P>,
  unitId: string,
): { units: U[]; pilots: P[] } | undefined {
  if (!roster.units.some((one) => one.unitId === unitId)) return undefined;
  let free = { units: [...roster.units], pilots: [...roster.pilots] };
  for (const { pilotId, assignedUnitId } of roster.pilots)
    if (assignedUnitId === unitId) free = unseatPilot(free, pilotId);
  return {
    units: free.units.filter((one) => one.unitId !== unitId),
    pilots: free.pilots,
  };
}
