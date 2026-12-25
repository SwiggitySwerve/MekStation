/**
 * The seats of a 'Mech with a crew of several people: who is awake, and what
 * that gives the unit. One owner for the player's battle, the computer and the
 * simulator (MegaMek 48fcb2f64 CrewType.java:47-63, Crew.java:1187-1280 and
 * 1799-1828).
 *
 * Wounds hit the whole crew at once (TWGameManager.java:18987), so
 * `pilotWounds` counts for every living seat. Each seat rolls for itself to
 * stay awake, and a cockpit critical can kill one seat alone.
 */
import type {
  IEquipmentOrder,
  IGameState,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay';

import { CREW_SWAP_ORDER_ID } from '@/types/gameplay/GameSessionStatusEvents';
import {
  type CrewSeatStatus,
  getMechCrewRoles,
  MECH_CREW_ROLES,
  type MechCrewRole,
  type MechCrewType,
  type PerCrewSeat,
} from '@/types/pilot/MechCrewType';

type CrewFacts = Pick<IUnitGameState, 'crewType' | 'crewSeats'>;
type CrewState = CrewFacts & Pick<IUnitGameState, 'pilotConscious'>;
type SeatSkills = Pick<
  IUnitGameState,
  'crewType' | 'crewSkills' | 'seatAtControls'
>;
interface ISkillsLog {
  readonly currentState: Pick<IGameState, 'units'>;
  readonly units?: readonly Pick<IGameUnit, 'id' | 'gunnery' | 'piloting'>[];
}
type SkillsAtWork = Partial<
  Pick<IUnitGameState, 'gunnery' | 'piloting' | 'seatAtControls'>
>;

/** Targets a dedicated gunner may fire at before one counts as secondary. */
const PRIMARY_TARGETS: Readonly<Record<MechCrewType, number>> = {
  TRIPOD: 3,
  SUPERHEAVY_TRIPOD: 3,
  QUADVEE: 3,
  DUAL: 2,
  COMMAND_CONSOLE: 1,
};

/** Crews with a cockpit slot for each seat (Mek.java:5888-5907). */
const SLOT_PER_SEAT: ReadonlySet<MechCrewType> = new Set<MechCrewType>([
  'QUADVEE',
  'DUAL',
  'COMMAND_CONSOLE',
]);

export type CrewRoster = readonly {
  readonly role: MechCrewRole;
  readonly status: CrewSeatStatus;
}[];

/** The seats with their roles; empty for a unit with one pilot. */
export function crewRoster(unit: CrewFacts): CrewRoster {
  const { crewType } = unit;
  if (!crewType) return [];
  const roles = getMechCrewRoles(crewType);
  return roles.map((role, seat) => ({
    role,
    status: unit.crewSeats?.[seat] ?? 'active',
  }));
}

type ConsoleCrew = SeatSkills & Pick<IUnitGameState, 'crewSeats' | 'crewSwap'>;

/**
 * The seat driving a command console. It stays at the controls while awake,
 * also when the other wakes up (Crew.java:1746-1750).
 */
function consoleDriver(
  unit: SeatSkills,
  seats: PerCrewSeat<CrewSeatStatus> | undefined,
): number {
  const now = unit.seatAtControls ?? 0;
  const other = 1 - now;
  const isAwake = (seat: number) => (seats?.[seat] ?? 'active') === 'active';
  return isAwake(now) || !isAwake(other) ? now : other;
}

/** The order to swap seats, or to stay after all. */
export function crewSwapOrders(unit: ConsoleCrew): readonly IEquipmentOrder[] {
  if (unit.crewType !== 'COMMAND_CONSOLE') return [];
  const other = 1 - consoleDriver(unit, unit.crewSeats);
  if (unit.crewSeats?.[other] === 'dead') return [];
  const on = unit.crewSwap !== 'ordered';
  return [
    {
      weaponId: CREW_SWAP_ORDER_ID,
      on,
      label: on ? 'Swap Crew Seats' : 'Keep Crew Seats',
      detail: on
        ? 'The other one drives and fires from next turn. No commander bonus to initiative in that turn.'
        : 'Takes back the order to swap.',
    },
  ];
}

/**
 * The crew as the next turn starts. Seats are swapped only if the other one is
 * awake by then; the order is gone either way (Crew.java:1893-1904).
 */
export function nextTurnCrewSwap(unit: ConsoleCrew): Partial<IUnitGameState> {
  if (unit.crewSwap === undefined) return {};
  const other = 1 - consoleDriver(unit, unit.crewSeats);
  if (
    unit.crewSwap !== 'ordered' ||
    (unit.crewSeats?.[other] ?? 'active') !== 'active'
  )
    return { crewSwap: undefined };
  return {
    seatAtControls: other,
    ...skillsAtWork({ ...unit, seatAtControls: other }, unit.crewSeats),
    crewSwap: 'done',
  };
}

const SEAT_LOSS = { unconscious: 'Unconscious', dead: 'Dead' } as const;

/** Who of the crew is out, for a unit's details: "Gunner Unconscious". */
export function crewLosses(unit: CrewFacts): readonly string[] {
  return crewRoster(unit).flatMap(({ role, status }) =>
    status === 'active' ? [] : [`${role} ${SEAT_LOSS[status]}`],
  );
}

function isActive(unit: CrewFacts, role: MechCrewRole): boolean {
  return crewRoster(unit).some(
    (seat) => seat.role === role && seat.status === 'active',
  );
}

const hasGunnersSeat = (unit: CrewFacts): boolean =>
  unit.crewType !== undefined && unit.crewType !== 'COMMAND_CONSOLE';

/** A pilot who does not also fire the guns. */
export function hasDedicatedPilot(unit: CrewFacts): boolean {
  return hasGunnersSeat(unit) && isActive(unit, MECH_CREW_ROLES.Pilot);
}

export function hasDedicatedGunner(unit: CrewFacts): boolean {
  return hasGunnersSeat(unit) && isActive(unit, MECH_CREW_ROLES.Gunner);
}

export function hasActiveTechOfficer(unit: CrewFacts): boolean {
  return isActive(unit, MECH_CREW_ROLES.TechOfficer);
}

/** Command console: one of the two flies and the other commands. */
export function hasActiveCommander(unit: CrewFacts): boolean {
  return (
    unit.crewType === 'COMMAND_CONSOLE' &&
    crewRoster(unit).every(({ status }) => status === 'active')
  );
}

/**
 * The commander counts for initiative only when they did not drive last turn
 * (Crew.java:1856-1867).
 */
export function hasCommanderForInitiative(unit: ConsoleCrew): boolean {
  return hasActiveCommander(unit) && unit.crewSwap !== 'done';
}

/** A dual cockpit whose gunner has only the guns to mind. */
export function hasDualCockpitGunner(unit: CrewFacts): boolean {
  return unit.crewType === 'DUAL' && hasDedicatedGunner(unit);
}

export function hasDualCockpitPilot(unit: CrewFacts): boolean {
  return unit.crewType === 'DUAL' && hasDedicatedPilot(unit);
}

/**
 * What the gunner's seat adds to every shot: someone else at the guns, or a
 * dual cockpit's gunner (ComputeAttackerToHitMods.java:398-412).
 */
export function gunnerModifier(unit: CrewFacts): number {
  if (!hasGunnersSeat(unit)) return 0;
  if (hasDedicatedGunner(unit)) return unit.crewType === 'DUAL' ? -1 : 0;
  return unit.crewType === 'DUAL' ? 1 : 2;
}

/**
 * What the pilot's seat adds to every piloting roll (TripodMek.java:274-281,
 * QuadVee.java:485-491, Mek.java:4189-4199). A dual cockpit's pilot who also
 * fires this turn gives no bonus.
 */
export function pilotSeatModifier(
  unit: CrewFacts & Pick<IUnitGameState, 'weaponsFiredThisTurn'>,
): number {
  if (!hasGunnersSeat(unit)) return 0;
  if (!hasDedicatedPilot(unit)) return unit.crewType === 'DUAL' ? 1 : 2;
  if (unit.crewType === 'QUADVEE') return 0;
  if (unit.crewType !== 'DUAL' || hasDedicatedGunner(unit)) return -1;
  return unit.weaponsFiredThisTurn?.length ? 0 : -1;
}

/** Added to the heat rolls against shutdown and explosion (HeatResolver.java:596,728,818). */
export function techOfficerHeatModifier(unit: CrewFacts): number {
  return hasActiveTechOfficer(unit) ? -2 : 0;
}

/** Compute.java:2707-2713. */
export function primaryTargetLimit(unit: CrewFacts): number {
  return unit.crewType && hasDedicatedGunner(unit)
    ? PRIMARY_TARGETS[unit.crewType]
    : 1;
}

/**
 * The gunnery of who is at the guns and the piloting of who drives. The regular
 * holder of a duty does it while awake, else the first of the crew who is
 * (Crew.java:1743-1779). A command console's one driver also fires, and stays
 * at the controls when the other wakes up (:1746-1750). Nothing for a crew
 * whose seats share one skill, or with nobody awake.
 */
export function skillsAtWork(
  unit: SeatSkills,
  seats?: PerCrewSeat<CrewSeatStatus>,
): SkillsAtWork {
  const { crewType, crewSkills } = unit;
  if (!crewType || !crewSkills) return {};
  const roles = getMechCrewRoles(crewType);
  const isAwake = (seat: number) => (seats?.[seat] ?? 'active') === 'active';
  const firstAwake = roles.findIndex((_, seat) => isAwake(seat));
  if (firstAwake < 0) return {};
  const onDuty = (seat: number) => (isAwake(seat) ? seat : firstAwake);
  const shared = crewType === 'COMMAND_CONSOLE';
  const driver = shared ? consoleDriver(unit, seats) : onDuty(0);
  const gunner = shared
    ? driver
    : onDuty(roles.indexOf(MECH_CREW_ROLES.Gunner));
  const atTheGuns = crewSkills[gunner];
  const driving = crewSkills[driver];
  return {
    ...(atTheGuns && { gunnery: atTheGuns.gunnery }),
    ...(driving && { piloting: driving.piloting }),
    ...(shared && { seatAtControls: driver }),
  };
}

/** The fields of a unit that follow from its seats. */
export function seatFields(
  unit: SeatSkills,
  seats: PerCrewSeat<CrewSeatStatus>,
): SkillsAtWork & Pick<IUnitGameState, 'crewSeats'> {
  return { crewSeats: seats, ...skillsAtWork(unit, seats) };
}

/**
 * A unit's skills at this point of the battle. The opening's are read only for
 * a unit whose state does not carry its own.
 */
export function skillsInBattle(
  { currentState, units }: ISkillsLog,
  unitId: string,
): { readonly gunnery?: number; readonly piloting?: number } {
  const now = currentState.units[unitId];
  const opening = units?.find(({ id }) => id === unitId);
  return {
    gunnery: now?.gunnery ?? opening?.gunnery,
    piloting: now?.piloting ?? opening?.piloting,
  };
}

/** The crew after these seats change; the unit can act while one is awake. */
export function withCrewSeats<T extends CrewState & SeatSkills>(
  unit: T,
  roles: readonly MechCrewRole[] | undefined,
  status: CrewSeatStatus,
): T {
  if (!unit.crewType || !roles?.length) return unit;
  const crewSeats = crewRoster(unit).map((seat) =>
    roles.includes(seat.role) && seat.status !== 'dead' ? status : seat.status,
  );
  return {
    ...unit,
    ...seatFields(unit, crewSeats),
    pilotConscious: crewSeats.includes('active'),
  };
}

/** The unit once its pilot, or this member of its crew, comes to. */
export function wokenPilot(
  unit: IUnitGameState,
  role: MechCrewRole | undefined,
): IUnitGameState {
  return role
    ? withCrewSeats(unit, [role], 'active')
    : { ...unit, pilotConscious: true };
}

/**
 * A cockpit critical kills the seat whose slot it hit
 * (TWGameManager.java:20991-21027). A tripod's one slot holds the whole crew.
 */
export function withCockpitSeatKilled(
  unit: IUnitGameState,
  hit: {
    readonly componentType: string;
    readonly location: string;
    readonly slotIndex: number;
  },
): IUnitGameState {
  if (
    hit.componentType !== 'cockpit' ||
    !unit.crewType ||
    !SLOT_PER_SEAT.has(unit.crewType)
  ) {
    return unit;
  }
  const seat = (unit.criticalSlotManifest?.[hit.location] ?? [])
    .filter((slot) => slot.componentType === 'cockpit')
    .findIndex((slot) => slot.slotIndex === hit.slotIndex);
  const role = getMechCrewRoles(unit.crewType)[seat];
  return role ? withCrewSeats(unit, [role], 'dead') : unit;
}
