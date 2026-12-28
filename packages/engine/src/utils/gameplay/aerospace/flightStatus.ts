/**
 * Whether an aircraft is in the air, off the map, or sits out a phase. Nearly
 * every battle rule asks this, so it stays apart from the flight itself
 * (`flightState.ts`).
 */
import type { IUnitGameState } from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';

import type { IAerospaceCombatState } from './state';

import { isRepresentedAerospaceAirborne } from '../combatAirborne';

export function aeroState(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): IAerospaceCombatState | undefined {
  return unit?.combatState?.kind === 'aero'
    ? unit.combatState.state
    : undefined;
}

/** The aircraft's state and its flight this turn, if it has made one. */
export function flownBy(unit: Pick<IUnitGameState, 'combatState'> | undefined):
  | {
      readonly state: IAerospaceCombatState;
      readonly flight: NonNullable<IAerospaceCombatState['flight']>;
    }
  | undefined {
  const state = aeroState(unit);
  return state?.flight && state.flight.path.length > 0
    ? { state, flight: state.flight }
    : undefined;
}

/** The unit is an aircraft in the air, which moves by flight orders only. */
export function isInFlight(
  unit: Pick<IUnitGameState, 'combatState' | 'destroyed'> | undefined,
): boolean {
  return (
    !!unit && !unit.destroyed && isRepresentedAerospaceAirborne(unit) === true
  );
}

/** The aircraft flew off and is not over the map. */
export function isOffMap(
  unit: Pick<IUnitGameState, 'combatState'> | undefined,
): boolean {
  return aeroState(unit)?.offMap === true;
}

/**
 * An aircraft off the map does nothing until its move brings it back, and one
 * that is out of control, shut down or without a waking pilot cannot be
 * steered (IAero.isOutControlTotal, Aero.java:588-590).
 */
export function aircraftSitsOut(
  unit: Pick<IUnitGameState, 'combatState' | 'destroyed'>,
  phase?: GamePhase,
): boolean {
  const state = aeroState(unit);
  if (!state) return false;
  if (state.offMap)
    return !(phase === GamePhase.Movement && state.returning === true);
  return (
    phase === GamePhase.Movement &&
    state.outOfControl === true &&
    isInFlight(unit)
  );
}
