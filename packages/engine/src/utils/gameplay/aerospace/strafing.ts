/**
 * What a strafing run may cover and fire. `flightAttack.ts` owns its roll,
 * `engine/InteractiveSession.strafing.ts` the order. MegaMek 48fcb2f64.
 */
import type { IHexCoordinate, IUnitGameState } from '@/types/gameplay';

import type { IFlightState } from './state';

import { firesWithoutAmmo } from '../ammoTracking/weapons';
import { isTagDesignatorWeapon } from '../designatorMarkers';
import { hexEquals } from '../hexMath';

/** A run is flown no higher than this (ComputeToHitIsImpossible.java:973). */
export const STRAFE_ALTITUDE = 3;
/** Hexes one run covers at most (FiringDisplay.java:2943). */
export const STRAFE_HEXES = 5;

type Flown = Pick<IUnitGameState, 'combatState'>;

function flightOf(unit: Flown | undefined): IFlightState | undefined {
  return unit?.combatState?.kind === 'aero'
    ? unit.combatState.state.flight
    : undefined;
}

/** The aircraft makes, or has made, a strafing run this turn. */
export function isStrafing(unit: Flown | undefined): boolean {
  return flightOf(unit)?.strafing !== undefined;
}

/** The unit marked as strafing; `terrain` is what it fires through. */
export function withStrafing<T extends Flown>(unit: T, terrain = 0): T {
  if (unit.combatState?.kind !== 'aero' || !unit.combatState.state.flight)
    return unit;
  const { state } = unit.combatState;
  return {
    ...unit,
    combatState: {
      kind: 'aero' as const,
      state: { ...state, flight: { ...state.flight, strafing: { terrain } } },
    },
  };
}

/**
 * Where on the flight path a run over `hexes` begins, or undefined when they
 * are not one to five hexes flown over one after the other in a line.
 */
function runStart(
  { path, facings }: IFlightState,
  hexes: readonly IHexCoordinate[],
): number | undefined {
  if (hexes.length < 1 || hexes.length > STRAFE_HEXES) return undefined;
  const start = path.findIndex((_, index) =>
    hexes.every((hex, offset) => {
      const flown = path[index + offset];
      return (
        flown !== undefined &&
        hexEquals(flown, hex) &&
        (offset === hexes.length - 1 ||
          facings[index + offset] === facings[index])
      );
    }),
  );
  return start < 0 ? undefined : start;
}

/** The longest run that begins at `from`, or none when it was not overflown. */
export function longestRun(
  unit: Flown,
  from: IHexCoordinate,
): readonly IHexCoordinate[] {
  const flight = flightOf(unit);
  const start =
    flight?.path.findIndex((hex, index) => index > 0 && hexEquals(hex, from)) ??
    -1;
  if (!flight || start < 0) return [];
  for (let length = STRAFE_HEXES; length > 1; length--) {
    const hexes = flight.path.slice(start, start + length);
    if (hexes.length === length && runStart(flight, hexes) !== undefined)
      return hexes;
  }
  return [from];
}

/**
 * Why no run over `hexes` can be flown. Next to the ground the aircraft must
 * come from another hex (ComputeToHitIsImpossible.java:977-985).
 */
export function strafeBlockedReason(
  unit: Flown,
  hexes: readonly IHexCoordinate[],
): string | undefined {
  const flight = flightOf(unit);
  const state =
    unit.combatState?.kind === 'aero' ? unit.combatState.state : undefined;
  if (!state || !flight || flight.path.length === 0)
    return 'Only an aircraft that has flown this turn strafes';
  if (state.spheroid) return 'A spheroid cannot strafe';
  if (state.altitude > STRAFE_ALTITUDE)
    return `Strafing needs altitude ${STRAFE_ALTITUDE} or less`;
  if (state.altitude < 1) return 'Only an aircraft in flight strafes';
  const start = runStart(flight, hexes);
  if (start === undefined)
    return `A run covers up to ${STRAFE_HEXES} hexes in a line that it flew over`;
  return state.altitude === 1 && start === 0
    ? 'At altitude 1 it cannot strafe the hex it started from'
    : undefined;
}

/** The hex from which the run reaches `hex`. */
export function hexBefore(
  unit: Flown,
  hex: IHexCoordinate,
): IHexCoordinate | undefined {
  const path = flightOf(unit)?.path ?? [];
  return path[path.findIndex((each) => hexEquals(each, hex)) - 1];
}

/**
 * Why the weapon stays silent in a run: only lasers, PPCs and flamers that
 * need no ammunition fire (ComputeToHitIsImpossible.java:998-1013).
 */
export function strafeWeaponBlockedReason(
  unit: Pick<IUnitGameState, 'ammoState'>,
  weapon: { readonly id: string; readonly name: string },
): string | undefined {
  return /laser|ppc|flamer/i.test(weapon.name) &&
    !isTagDesignatorWeapon(weapon) &&
    firesWithoutAmmo(unit.ammoState, weapon.name, weapon.id)
    ? undefined
    : 'Only lasers, PPCs and flamers without ammunition strafe';
}
