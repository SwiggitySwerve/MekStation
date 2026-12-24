/**
 * Which battle wrecks the workshop can bring back, and when one is back.
 * Rules: repair/RULES.md.
 */
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { frameLost, isBeyondRepair } from '@/lib/finances/beyondRepair';

export { isBeyondRepair };

/** A lost location, a destroyed part or missing structure. Armor is not. */
function isBroken(state: IUnitCombatState, maxState?: IUnitMaxState): boolean {
  return (
    state.destroyedLocations.length > 0 ||
    state.destroyedComponents.length > 0 ||
    Object.entries(maxState?.maxStructurePerLocation ?? {}).some(
      ([place, max]) => (state.currentStructurePerLocation[place] ?? max) < max,
    )
  );
}

/**
 * The record of a unit a battle destroyed and the company brought off the
 * field. With its frame gone, or with no structure recorded, it stays as it
 * is. With nothing broken (only the crew was lost) it can fight. Otherwise, or
 * when its full values are not known, it is a wreck that waits for the workshop.
 */
export function recoverWreck(
  state: IUnitCombatState,
  maxState?: IUnitMaxState,
): IUnitCombatState {
  if (
    Object.keys(state.currentStructurePerLocation).length === 0 ||
    frameLost(state)
  )
    return state;
  return !maxState || isBroken(state, maxState)
    ? { ...state, wreckRecovered: true }
    : { ...state, combatReady: true };
}

/** A recovered wreck can fight again once nothing on it is broken. */
export function returnRepairedWreck(
  state: IUnitCombatState,
  maxState: IUnitMaxState | undefined,
): IUnitCombatState {
  if (!state.wreckRecovered || !maxState || isBroken(state, maxState))
    return state;
  const { wreckRecovered: _, ...repaired } = state;
  return { ...repaired, combatReady: true };
}
