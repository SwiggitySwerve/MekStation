/**
 * The hexes an artillery blast reaches and where a miss comes down.
 * Rules: RULES.md. MegaMek 48fcb2f64a1b.
 */
import type { Facing, IHex, IHexCoordinate, IHexGrid } from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';

import { blastCells, type IBlastCell } from '../blastShape';
import {
  coordToKey,
  hexAdd,
  hexNeighbor,
  hexRing,
  hexScale,
  hexSubtract,
} from '../hexMath';
import { blastRadius, type IArtilleryWeapon } from './artilleryWeapons';

/** Every hex and level a shell reaches; on open ground the blast rises too. */
export function shellBlast(
  shell: Pick<IArtilleryWeapon, 'damage' | 'falloff'>,
  center: IHexCoordinate,
  impact: IHex,
): readonly IBlastCell[] {
  const { damage, falloff } = shell;
  const rings = Array.from({ length: blastRadius(shell) }, (_, index) =>
    hexRing(center, index + 1),
  );
  return blastCells(
    { center, damage, rings, falloff, column: falloff },
    impact,
  );
}

/** Hexes a missed shell drifts (Scatter.java:52-68, ArtilleryCannonWeaponHandler.java:169). */
export function scatterDistance(
  { kind }: Pick<IArtilleryWeapon, 'kind'>,
  marginOfFailure: number,
  obliqueArtilleryman: boolean,
): number {
  if (kind === 'cannon') return Math.floor((marginOfFailure + 1) / 2);
  return Math.max(0, marginOfFailure - (obliqueArtilleryman ? 2 : 0));
}

/** Where a shell comes down: on the hex, where a miss drifts, or off the map. */
export function landingHex(shot: {
  readonly shell: Pick<IArtilleryWeapon, 'kind'>;
  readonly hex: IHexCoordinate;
  readonly hit: boolean;
  readonly marginOfFailure: number;
  readonly oblique: boolean;
  readonly d6Roller: D6Roller;
  readonly board: IHexGrid | undefined;
}): IHexCoordinate | undefined {
  const { shell, hex, board } = shot;
  const landing = shot.hit
    ? hex
    : scatteredHex(
        hex,
        scatterDistance(shell, shot.marginOfFailure, shot.oblique),
        shot.d6Roller,
      );
  return !board || board.hexes.has(coordToKey(landing)) ? landing : undefined;
}

/** The hex a missed shell lands in: a die picks one of the six directions. */
export function scatteredHex(
  target: IHexCoordinate,
  distance: number,
  d6Roller: D6Roller,
): IHexCoordinate {
  const direction = (d6Roller() - 1) as Facing;
  const step = hexSubtract(hexNeighbor(target, direction), target);
  return hexAdd(target, hexScale(step, distance));
}
