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
import { coordToKey, hexNeighbor, hexNeighbors, hexRing } from '../hexMath';
import { BOMBS, isFuelAir } from './bombs';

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

/** How far a blast reaches and what it loses with each ring. */
const REACH: Partial<
  Record<BombType, { readonly radius: number; readonly falloff: number }>
> = {
  cluster: { radius: 1, falloff: 0 },
  fuelAirSmall: { radius: 2, falloff: 10 },
  fuelAirLarge: { radius: 3, falloff: 10 },
};

/** What a fuel-air bomb does in its last ring, where the falloff leaves none. */
const FUEL_AIR_EDGE = 5;

/**
 * The blast of one bomb: a high-explosive one harms its hex, a cluster bomb
 * the six around it as much, a fuel-air bomb less with each ring and 5 in the
 * last, at the level it goes off at (AreaEffectHelper.java:1176-1192).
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
  const { radius, falloff } = REACH[type] ?? { radius: 0, falloff: 0 };
  const rings = Array.from({ length: radius }, (_, index) =>
    index === 0 ? hexNeighbors(center) : hexRing(center, index + 1),
  );
  const { damage } = BOMBS[type];
  const elevation = level ?? tile.elevation;
  return [
    ...blastCells({ center, damage, rings, falloff }, { ...tile, elevation }),
    ...(isFuelAir(type)
      ? hexRing(center, radius).map((hex) => ({
          hex,
          level: elevation,
          damage: FUEL_AIR_EDGE,
          toBuilding: 1,
        }))
      : []),
  ];
}
