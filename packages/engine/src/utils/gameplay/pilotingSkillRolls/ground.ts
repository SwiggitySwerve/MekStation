/** What the ground adds to a piloting roll, and which checks never read it. */
import type {
  IHexCoordinate,
  IHexGrid,
  IPendingPSR,
  IUnitGameState,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { hasQuadVeeWheels, rollsOnDrives } from '../movement/quadVee';
import {
  terrainAt,
  terrainFeaturesFromTag,
  terrainPilotingModifier,
} from '../movement/terrainFeatureQueries';
import { getPSRTrigger } from './psrTrigger';
import { PSRTrigger } from './types';

/**
 * Where a piloting roll is made: the board, and the hex when it is not the one
 * the unit is in. `null` for a roll that takes no ground.
 */
export type IRollGround = {
  readonly grid: IHexGrid | undefined;
  readonly hex?: IHexCoordinate;
} | null;

/**
 * MegaMek 48fcb2f64 makes these rolls without the ground: water
 * (Entity.java:9641-9677), ice (9241-9294), a backward level change
 * (MovePathHandler.java:4649-4664), a building's wall and an AirMek's landing.
 */
const CHECKS_WITHOUT_GROUND: ReadonlySet<PSRTrigger> = new Set([
  PSRTrigger.EnteringWater,
  PSRTrigger.MovingOnIce,
  PSRTrigger.BackwardLevelChange,
  PSRTrigger.EnteringBuilding,
  PSRTrigger.AirMekLanding,
]);

export function takesGround(psr: IPendingPSR): boolean {
  return !psr.noGround && !CHECKS_WITHOUT_GROUND.has(getPSRTrigger(psr));
}

/**
 * The ground's modifier for a unit that is on it (Entity.java:13623-13627).
 * A vehicle's driving rolls bring their own (`vehicleTerrainModifier`). A
 * QuadVee on its wheels takes 1 for thin snow (QuadVee.java:500-505).
 */
export function groundUnder(
  unit: IUnitGameState,
  ground: IRollGround,
  abilities: readonly string[],
): number {
  if (
    !ground?.grid ||
    unit.combatState?.kind === 'vehicle' ||
    (unit.lamAirMekAltitude ?? 0) > 0
  )
    return 0;
  const features = terrainFeaturesFromTag(
    terrainAt(ground.grid, ground.hex ?? unit.position),
  );
  const thinSnow =
    rollsOnDrives(unit) &&
    hasQuadVeeWheels(unit) &&
    features.some(
      ({ type, level }) => type === TerrainType.Snow && level === 1,
    );
  return terrainPilotingModifier(features, abilities) + (thinSnow ? 1 : 0);
}
