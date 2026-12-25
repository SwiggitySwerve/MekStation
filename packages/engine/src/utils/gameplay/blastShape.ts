/**
 * The shape of a blast: one function for bombs and artillery. MegaMek
 * 48fcb2f64 AreaEffectHelper.java:1122-1225 (`shapeBlast`).
 */
import type { IHex, IHexCoordinate } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';

import { terrainFeaturesFromString } from './terrainEncoding';

/** Damage at one level of one hex. */
export interface IBlastCell {
  readonly hex: IHexCoordinate;
  /** Level on the map, as `IHex.elevation` counts, not above the hex. */
  readonly level: number;
  readonly damage: number;
  /** Times its damage that a building takes. */
  readonly toBuilding: number;
}

interface IBlastShape {
  readonly center: IHexCoordinate;
  readonly damage: number;
  /** The hexes 1, 2 and so on away from the center, in the order they are hit. */
  readonly rings: readonly (readonly IHexCoordinate[])[];
  /** Points lost with each ring. */
  readonly falloff: number;
  /** Points lost with each level that the blast rises on open ground. */
  readonly column?: number;
}

/** Whether a blast here spreads through the levels above and below. */
function isEnclosed({ terrain }: IHex): boolean {
  return terrainFeaturesFromString(terrain).some(
    ({ type }) => type === TerrainType.Building || type === TerrainType.Water,
  );
}

/**
 * Every hex and level a blast reaches, the center first. In a building or water
 * it also spreads two levels up and down, or one without a ring, with rings at
 * the levels next to the impact. A building takes three times the damage in the
 * hex and level hit, twice next to it and once farther out; from a blast
 * without a ring twice and once (TWGameManager.java:32150-32195).
 */
export function blastCells(
  { center, damage, rings, falloff, column }: IBlastShape,
  impact: IHex,
): readonly IBlastCell[] {
  const wide = rings.length > 0;
  const cell = (
    hex: IHexCoordinate,
    ring: number,
    up: number,
    points: number,
  ): IBlastCell => ({
    hex,
    level: impact.elevation + up,
    damage: points,
    toBuilding: Math.max(1, (wide ? 3 : 2) - ring - Math.abs(up)),
  });
  const at = (up: number, points: number) => cell(center, 0, up, points);
  const around = (up: number) =>
    rings.flatMap((hexes, index) => {
      const points = damage - (index + 1) * falloff;
      return points > 0
        ? hexes.map((hex) => cell(hex, index + 1, up, points))
        : [];
    });
  const half = Math.ceil(damage / 2);

  if (!isEnclosed(impact)) {
    const above: IBlastCell[] = [];
    if (column)
      for (let up = 1; damage - up * column > 0; up++)
        above.push(at(up, damage - up * column));
    return [at(0, damage), ...above, ...around(0)];
  }
  if (!wide) return [at(0, damage), at(1, half), at(-1, half)];
  return [
    at(0, damage),
    ...around(0),
    at(1, damage),
    at(2, half),
    at(-1, damage),
    at(-2, half),
    ...around(1),
    ...around(-1),
  ];
}
