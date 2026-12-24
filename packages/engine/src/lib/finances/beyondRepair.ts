/** Which battle wrecks can never be repaired. Rules: repair/RULES.md. */
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { isCenterTorso } from '@/types/campaign/UnitCombatState';
import { isSmallUnitRecord } from '@/utils/gameplay/infantry/smallUnitLocations';

/** Vehicle places that can be lost without wrecking it. */
const REPLACEABLE_VEHICLE_PLACE = /turret|rotor|body/i;

/**
 * True when what holds the unit together is gone: a 'Mech's center torso, or
 * any vehicle location other than a turret, the rotor or the body, or an
 * aircraft's structural integrity (MekHQ e7adc2c6f Unit.java:1073-1100,
 * VehicleLocations.java). A platoon or squad is gone with its last trooper: the
 * others are replaced, and Unit.java:1012-1105 asks nothing of infantry.
 */
export function frameLost(state: IUnitCombatState): boolean {
  if (isSmallUnitRecord(state.currentStructurePerLocation))
    return Object.values(state.currentStructurePerLocation).every(
      (troopers) => troopers <= 0,
    );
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
