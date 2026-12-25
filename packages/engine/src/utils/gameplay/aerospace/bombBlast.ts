/** Where a bomb comes down and what its blast reaches. MegaMek 48fcb2f64. */
import type {
  BombingKind,
  Facing,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';
import type { BombType } from './bombs';

import { blastCells, type IBlastCell } from '../blastShape';
import { coordToKey, hexNeighbor, hexNeighbors } from '../hexMath';
import { BOMBS } from './bombs';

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
 * the six around it as much.
 */
export function bombBlast(
  type: BombType,
  center: IHexCoordinate,
  grid: IHexGrid,
  /** The level it goes off at; the ground when left out. */
  level?: number,
): readonly IBlastCell[] {
  const tile = grid.hexes.get(coordToKey(center));
  if (!tile) return [];
  const rings = type === 'cluster' ? [hexNeighbors(center)] : [];
  const { damage } = BOMBS[type];
  return blastCells(
    { center, damage, rings, falloff: 0 },
    {
      ...tile,
      elevation: level ?? tile.elevation,
    },
  );
}
