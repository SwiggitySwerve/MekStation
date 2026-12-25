import type { IUnitGameState } from '@/types/gameplay';
import type { ITerrainFeature } from '@/types/gameplay/TerrainTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { squadAltitude } from './movement/squadFlight';

type RepresentedAirborneUnit = Pick<IUnitGameState, 'combatState'> &
  Partial<Pick<IUnitGameState, 'destroyed'>>;

/**
 * Represented aerospace airborne disjunction (`Entity.isAirborne()`).
 * MegaMek 48fcb2f64 `Entity.java:15944-15948`; `IAero.java:945-979`.
 * Native precedence: destruction gates altitude, not flight mode.
 */
export function isRepresentedAerospaceAirborne(
  unit: RepresentedAirborneUnit,
): boolean | undefined {
  const combat = unit.combatState;
  if (combat?.kind !== 'aero') return undefined;
  const destroyed = unit.destroyed === true || combat.state.destroyed === true;
  const flightModeActive =
    combat.state.airborneState === 'airborne' ||
    combat.state.airborneState === 'taking-off' ||
    combat.state.airborneState === 'landing';
  return (!destroyed && combat.state.altitude > 0) || flightModeActive;
}

/**
 * Represented VTOL/WiGE airborne check (`Entity.isAirborneVTOLorWIGE()`).
 * MegaMek 48fcb2f64 `Entity.java:14126-14146`.
 */
function isRepresentedAirborneVTOLOrWiGE(
  unit: RepresentedAirborneUnit,
  terrainFeatures: readonly ITerrainFeature[] = [],
): boolean | undefined {
  const combat = unit.combatState;
  let elevation = squadAltitude(unit);
  if (combat?.kind === 'vehicle') {
    const { motionType, altitude, destroyed } = combat.state;
    if (
      destroyed === true ||
      (motionType !== GroundMotionType.VTOL &&
        motionType !== GroundMotionType.WIGE)
    ) {
      return false;
    }
    elevation = altitude;
  } else if (combat?.kind !== 'squad' && combat?.kind !== 'platoon') {
    return undefined;
  }
  if (unit.destroyed === true) return false;
  if (elevation === undefined) return undefined;
  if (elevation <= 0) return false;
  return !isOnOrInStructure(terrainFeatures, elevation);
}

/**
 * True on or inside a building or bridge of the hex: its level is at least the
 * elevation above the hex surface (Entity.java:14133-14141).
 */
export function isOnOrInStructure(
  terrainFeatures: readonly ITerrainFeature[],
  elevation: number,
): boolean {
  return terrainFeatures.some(
    (feature) =>
      (feature.type === TerrainType.Building ||
        feature.type === TerrainType.Bridge) &&
      feature.level >= elevation,
  );
}

/**
 * Native Entity airborne disjunction, not the caller's represented flag.
 * MegaMek 48fcb2f64 Entity.java:14126-14148,15944-15948;
 * IAero.java:945-979. See combatAirborne.RULES.md for lifecycle mapping.
 */
export function deriveTargetIsAirborne(
  unit: Pick<IUnitGameState, 'combatState' | 'destroyed'>,
  terrainFeatures: readonly ITerrainFeature[] = [],
): boolean | undefined {
  const combat = unit.combatState;
  if (!combat) return undefined;

  if (combat.kind === 'aero') {
    return isRepresentedAerospaceAirborne(unit);
  }

  // A vehicle, or a squad or platoon with a recorded altitude. Other families
  // have no established native flight/elevation mapping here.
  return isRepresentedAirborneVTOLOrWiGE(unit, terrainFeatures);
}
