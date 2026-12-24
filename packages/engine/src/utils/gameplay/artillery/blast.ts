/**
 * The shape of an artillery blast and where a miss comes down.
 * Rules: RULES.md. MegaMek 48fcb2f64a1b.
 */
import type { Facing, IHexCoordinate, IHexGrid } from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';

import {
  coordToKey,
  hexAdd,
  hexNeighbor,
  hexRing,
  hexScale,
  hexSubtract,
} from '../hexMath';
import { blastRadius, type IArtilleryWeapon } from './artilleryWeapons';

/** Damage at one level of one hex. */
export interface IBlastCell {
  readonly hex: IHexCoordinate;
  /** Level on the map, not above the hex. */
  readonly level: number;
  readonly damage: number;
}

/** Rings around the center at one level, without the center. */
function rings(
  shell: Pick<IArtilleryWeapon, 'damage' | 'falloff'>,
  center: IHexCoordinate,
  level: number,
): readonly IBlastCell[] {
  return Array.from({ length: blastRadius(shell) }, (_, index) => index + 1)
    .map((ring) => ({ ring, damage: shell.damage - ring * shell.falloff }))
    .filter(({ damage }) => damage > 0)
    .flatMap(({ ring, damage }) =>
      hexRing(center, ring).map((hex) => ({ hex, level, damage })),
    );
}

/**
 * Every hex and level a shell reaches, the center first
 * (AreaEffectHelper.java:1122-1225). On open ground the blast rises in a
 * column; in a building or water it spreads two levels up and down instead,
 * with rings at the levels next to the impact.
 */
export function blastCells(
  shell: Pick<IArtilleryWeapon, 'damage' | 'falloff'>,
  center: IHexCoordinate,
  level: number,
  enclosed: boolean,
): readonly IBlastCell[] {
  const { damage, falloff } = shell;
  const at = (up: number, points: number): IBlastCell => ({
    hex: center,
    level: level + up,
    damage: points,
  });
  const cells: IBlastCell[] = [at(0, damage)];
  if (!enclosed) {
    for (let up = 1; damage - up * falloff > 0; up++)
      cells.push(at(up, damage - up * falloff));
    return [...cells, ...rings(shell, center, level)];
  }
  cells.push(...rings(shell, center, level));
  const half = Math.ceil(damage / 2);
  if (blastRadius(shell) === 0) return [...cells, at(1, half), at(-1, half)];
  return [
    ...cells,
    at(1, damage),
    at(2, half),
    at(-1, damage),
    at(-2, half),
    ...rings(shell, center, level + 1),
    ...rings(shell, center, level - 1),
  ];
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
