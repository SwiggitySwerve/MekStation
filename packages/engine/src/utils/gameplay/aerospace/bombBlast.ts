/** Where a bomb comes down and what its blast reaches. MegaMek 48fcb2f64. */
import type { BombingKind, IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { type Facing, TerrainType } from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';
import type { BombType } from './bombs';

import { coordToKey, hexNeighbor, hexNeighbors } from '../hexMath';
import { terrainFeaturesFromString } from '../terrainEncoding';
import { BOMBS } from './bombs';

/** One hex at one level that the blast reaches. */
export interface IBlastPlace {
  readonly hex: IHexCoordinate;
  /** Absolute level, as `IHex.elevation` counts. */
  readonly level: number;
  readonly damage: number;
  /** Times its damage that a building takes. */
  readonly toBuilding: number;
}

/** The die for the way of a bomb from level flight: left, ahead or right. */
function driftInFlight(die: number, facing: Facing): Facing {
  const turn = die <= 2 ? 5 : die >= 5 ? 1 : 0;
  return ((facing + turn) % 6) as Facing;
}

/**
 * Where a bomb that missed by `margin` comes down: any way from a dive, ahead
 * of the aircraft from level flight (BombAttackHandler.java:265-300,
 * Scatter.java `omnidirectional`, `frontArc`).
 */
export function scatteredHex(
  hex: IHexCoordinate,
  kind: BombingKind,
  /** The facing in which the aircraft left the hex. */
  facing: Facing,
  margin: number,
  d6Roller: D6Roller,
): IHexCoordinate {
  const die = d6Roller();
  const way =
    kind === 'dive-bomb' ? ((die - 1) as Facing) : driftInFlight(die, facing);
  let landed = hex;
  for (let step = 0; step < margin; step++) landed = hexNeighbor(landed, way);
  return landed;
}

/**
 * The blast of one bomb: a high-explosive one harms its hex, a cluster bomb
 * the six around it as much. Over water and at a building it also reaches the
 * levels above and below (AreaEffectHelper.java:1122-1225). A building takes
 * its damage twice or, from a cluster bomb, three times in the hex and less
 * farther out (TWGameManager.java:32150-32185).
 */
export function bombBlast(
  type: BombType,
  center: IHexCoordinate,
  grid: IHexGrid,
): readonly IBlastPlace[] {
  const tile = grid.hexes.get(coordToKey(center));
  if (!tile) return [];
  const { damage } = BOMBS[type];
  const wide = type === 'cluster';
  const half = Math.ceil(damage / 2);
  const toBuilding = (steps: number) => {
    if (wide) return Math.max(1, 3 - steps);
    return steps === 0 ? 2 : 1;
  };
  const inHex = (step: number, dealt: number): IBlastPlace => ({
    hex: center,
    level: tile.elevation + step,
    damage: dealt,
    toBuilding: toBuilding(Math.abs(step)),
  });
  const around = (step: number): readonly IBlastPlace[] =>
    wide
      ? hexNeighbors(center).map((hex) => ({
          hex,
          level: tile.elevation + step,
          damage,
          toBuilding: toBuilding(Math.abs(step) + 1),
        }))
      : [];
  const level = [inHex(0, damage), ...around(0)];
  const reaches = terrainFeaturesFromString(tile.terrain).some(
    ({ type: terrain }) =>
      terrain === TerrainType.Building || terrain === TerrainType.Water,
  );
  if (!reaches) return level;
  return wide
    ? [
        ...level,
        inHex(1, damage),
        inHex(2, half),
        inHex(-1, damage),
        inHex(-2, half),
        ...around(1),
        ...around(-1),
      ]
    : [...level, inHex(1, half), inHex(-1, half)];
}
