/**
 * Which battle wrecks the workshop can bring back, and when one is back.
 * Rules: repair/RULES.md.
 */
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { isCenterTorso } from '@/types/campaign/UnitCombatState';

/** Vehicle places that can be lost without wrecking it. */
const REPLACEABLE_VEHICLE_PLACE = /turret|rotor|body/i;

/**
 * True when what holds the unit together is gone: a 'Mech's center torso, or
 * any vehicle location other than a turret, the rotor or the body, or an
 * aircraft's structural integrity (MekHQ e7adc2c6f Unit.java:1073-1100,
 * VehicleLocations.java).
 */
function frameLost(state: IUnitCombatState): boolean {
  const lost = [
    ...state.destroyedLocations,
    ...Object.entries(state.currentStructurePerLocation)
      .filter(([, points]) => points <= 0)
      .map(([place]) => place),
  ];
  return Object.keys(state.currentStructurePerLocation).some(isCenterTorso)
    ? lost.some(isCenterTorso)
    : lost.some((place) => !REPLACEABLE_VEHICLE_PLACE.test(place));
}

/**
 * The one answer to "can this unit ever be repaired": no when its frame is
 * gone, or when it cannot fight and was not recovered from the field.
 */
export function isBeyondRepair(
  state: IUnitCombatState,
  maxState?: IUnitMaxState,
): boolean {
  // Written off comes first: such an old record may hold no locations at all.
  return (
    (!state.wreckRecovered &&
      // Heat cools after a battle, so it does not keep a unit destroyed.
      deriveRosterReadiness({ ...state, heatEnd: 0 }, maxState) ===
        'Destroyed') ||
    frameLost(state)
  );
}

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
