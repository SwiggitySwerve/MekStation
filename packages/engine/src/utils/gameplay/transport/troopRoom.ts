/**
 * Whether a platoon or squad fits into a vehicle (MegaMek 48fcb2f64). What is
 * aboard keeps the space it took when it went in: its losses free none
 * (InfantryCompartment.java:108-119, 160-171).
 */
import type {
  IGameState,
  ITransportMass,
  ITroopRoom,
  IUnitGameState,
} from '@/types/gameplay';

import { getSurvivingTroopers } from '@/utils/gameplay/battlearmor/state';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import { passengersOf } from '../gameState/passengerState';

function livingTroopers({ combatState }: IUnitGameState): number {
  if (combatState?.kind === 'platoon')
    return combatState.state.survivingTroopers;
  return combatState?.kind === 'squad'
    ? getSurvivingTroopers(combatState.state)
    : 0;
}

/** The guns that still have a crew (ConvInfantry.java:2640-2664). */
function crewedGuns(guns: readonly number[], troopers: number): number {
  let crews = 0;
  let tons = 0;
  for (const gun of guns) {
    crews += Math.max(2, Math.ceil(gun));
    if (crews > troopers) break;
    tons += gun;
  }
  return tons;
}

/** Tons a unit weighs now, by its living troopers, in half tons. */
function tonsOf(mass: ITransportMass, troopers: number): number {
  return ceilToHalfTon(
    mass.perTrooper * troopers +
      mass.fixed +
      crewedGuns(mass.guns ?? [], troopers),
  );
}

/** What `unit` takes of `room`; undefined for a unit the room is not for. */
function spaceFor(room: ITroopRoom, unit: IUnitGameState): number | undefined {
  const { combatState, transportMass } = unit;
  if (!transportMass) return undefined;
  if (combatState?.kind !== 'platoon' && combatState?.kind !== 'squad')
    return undefined;
  switch (room.kind) {
    case 'compartment':
      return tonsOf(transportMass, livingTroopers(unit));
    case 'infantryBay':
      return transportMass.cubicle;
    case 'battleArmorBay':
      return combatState.kind === 'squad' ? 1 : undefined;
  }
}

/**
 * The first room of the carrier that takes the unit, as MegaMek chooses it
 * (Entity.java:10168-10197), and the space it takes there.
 */
export function freeRoomFor(
  state: Pick<IGameState, 'passengers'>,
  carrier: IUnitGameState,
  unit: IUnitGameState,
): { readonly room: number; readonly space: number } | undefined {
  const aboard = passengersOf(state, carrier.id);
  for (const [index, room] of (carrier.troopRooms ?? []).entries()) {
    const taken = aboard
      .filter((passenger) => passenger.room === index)
      .reduce((sum, { space }) => sum + space, 0);
    const space = spaceFor(room, unit);
    if (space !== undefined && taken + space <= room.space)
      return { room: index, space };
  }
  return undefined;
}
