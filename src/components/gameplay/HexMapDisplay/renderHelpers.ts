import {
  HEX_SIZE,
  HEX_COLORS,
  hexToPixel as layoutHexToPixel,
} from '@/constants/hexMap';
import {
  TERRAIN_COLORS,
  WATER_DEPTH_COLORS,
  TERRAIN_PATTERNS,
} from '@/constants/terrain';
import {
  IHexCoordinate,
  IHexTerrain,
  type ITerrainFeature,
  type MapIsometricRotationStep,
  TerrainType,
} from '@/types/gameplay';
import { TERRAIN_PROPERTIES, CoverLevel } from '@/types/gameplay/TerrainTypes';
import { hexesInRange } from '@/utils/gameplay/hexMath';

// =============================================================================
// Coordinate Math
// =============================================================================

/**
 * Convert axial hex coordinates to pixel position.
 */
export function hexToPixel(hex: IHexCoordinate): { x: number; y: number } {
  return layoutHexToPixel(hex.q, hex.r);
}

/**
 * Generate hexes within a radius.
 */
export function generateHexesInRadius(radius: number): IHexCoordinate[] {
  // A negative-zero centre keeps the q of a radius-0 board at -0.
  return hexesInRange({ q: -0, r: -0 }, radius).slice();
}

// =============================================================================
// SVG Generation
// =============================================================================

/**
 * Serialize one SVG coordinate at a fixed thousandth-of-a-unit precision.
 *
 * Server and browser `Math.cos`/`Math.sin` can differ in the last bit,
 * which made raw path text (e.g. `4.898587196589413e-15`) mismatch during
 * hydration. Fixed precision gives both runtimes the same text, and
 * number-to-string never prints `-0` or an exponent at map scale.
 */
export function formatSvgCoordinate(value: number): string {
  return `${Math.round(value * 1000) / 1000}`;
}

/** The corners of a hex, from the right one on clockwise on the map. */
export function hexPoints(
  cx: number,
  cy: number,
  size: number,
  corners = 6,
  first = 0,
): { x: number; y: number }[] {
  return Array.from({ length: corners }, (_, i) => {
    const angleRad = (Math.PI / 180) * 60 * ((i + first) % 6);
    return {
      x: cx + size * Math.cos(angleRad),
      y: cy + size * Math.sin(angleRad),
    };
  });
}

/** An open path through the points. */
export function outlinePath(
  points: readonly { readonly x: number; readonly y: number }[],
): string {
  return `M${points
    .map(({ x, y }) => `${formatSvgCoordinate(x)},${formatSvgCoordinate(y)}`)
    .join('L')}`;
}

/**
 * Generate the tile perimeter, or its complete viewer-facing sides: three, or
 * the two of a hex that stands on a point. The parent rotates the ground before
 * projecting it, so start the half outline at its corner furthest right on
 * screen.
 */
export function hexPath(
  cx: number,
  cy: number,
  size = HEX_SIZE,
  frontHalfAt?: MapIsometricRotationStep,
): string {
  if (frontHalfAt === undefined)
    return `${outlinePath(hexPoints(cx, cy, size))}Z`;
  return outlinePath(
    hexPoints(
      cx,
      cy,
      size,
      Number.isInteger(frontHalfAt) ? 4 : 3,
      6 - Math.floor(frontHalfAt),
    ),
  );
}

// =============================================================================
// Terrain Helpers
// =============================================================================

import { foliageLevel } from '@/utils/gameplay/foliage';
import { getPrimaryTerrainFeature } from '@/utils/gameplay/terrainMovementCost';

/** What a feature hides of a unit in it; jungle does by its level, as woods. */
export function featureCoverLevel(feature: ITerrainFeature): CoverLevel {
  return foliageLevel(feature) >= 2
    ? CoverLevel.Full
    : TERRAIN_PROPERTIES[feature.type].coverLevel;
}

export function getTerrainCoverLevel(
  terrain: IHexTerrain | undefined,
): CoverLevel {
  const feature = getPrimaryTerrainFeature(terrain);
  return feature ? featureCoverLevel(feature) : CoverLevel.None;
}

export function getTerrainFill(terrain: IHexTerrain | undefined): string {
  const feature = getPrimaryTerrainFeature(terrain);
  if (!feature) return HEX_COLORS.hexFill;
  // The amber is the line's or the bank's alone: the ground round it stays clear.
  if (
    feature.type === TerrainType.Trench ||
    feature.type === TerrainType.Rampart
  )
    return TERRAIN_COLORS[TerrainType.Clear];

  if (feature.type === TerrainType.Water) {
    const depthIndex = Math.min(feature.level, 3);
    return WATER_DEPTH_COLORS[depthIndex] ?? WATER_DEPTH_COLORS[1];
  }

  const patternId =
    TERRAIN_PATTERNS[
      foliageLevel(feature) === 1 ? TerrainType.LightWoods : feature.type
    ];
  if (patternId) {
    return `url(#${patternId})`;
  }

  return TERRAIN_COLORS[feature.type] ?? HEX_COLORS.hexFill;
}
