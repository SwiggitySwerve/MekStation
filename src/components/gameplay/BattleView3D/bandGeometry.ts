/**
 * Renderer-agnostic movement-band geometry for the 3D battle view (no three
 * import). It only projects the cells and edges `movementBands` already
 * classified; it decides no reachability, run threshold or evasion bracket.
 *
 * - Tint: a translucent hex top per cell in the shared movement colour for its
 *   mode (walk / run / jump), laid just above the terrain.
 * - Contours: a flat strip inside the owning cell along each listed edge, in
 *   the same edge colours as the 2D `MovementBands` layer. Run strips start on
 *   the shared edge and walk strips sit just inside them, so where the walk
 *   and run perimeters coincide both stay visible (the 2D layer insets walk
 *   the same way). Evasion is a thin, nearly black strip on the rim, drawn
 *   just above a run strip it coincides with so it reads as a dark edging.
 *   Strip ends are mitred on the hex corner rays, so strips on neighbouring
 *   edges of one cell meet without overlapping.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */

import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_COLORS } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type {
  IMovementBandCell,
  IMovementBandEdge,
} from '../turnSequence/movementBands';
import type { IBoard3D, IBoardHex3D } from './battleView3d.model';

import { hexToWorld } from './battleView3d.model';

export const BAND_TINT_COLOURS: Readonly<
  Record<IMovementBandCell['mode'], string>
> = {
  walk: HEX_COLORS.movementRangeWalk,
  run: HEX_COLORS.movementRangeRun,
  jump: HEX_COLORS.movementRangeJump,
};

export const BAND_CONTOUR_COLOURS: Readonly<
  Record<IMovementBandEdge['kind'], string>
> = {
  walk: HEX_COLORS.movementBandWalkEdge,
  run: HEX_COLORS.movementBandRunEdge,
  evasion: HEX_COLORS.movementBandEvasionEdge,
};

/** Lifts above the hex top: tint, then contours, all below routes (0.045). */
export const BAND_TINT_LIFT = 0.012;
export const BAND_CONTOUR_LIFT = 0.024;
const EVASION_LIFT = 0.003;
/** Distance in from the shared edge to each strip's outer and inner side;
 * widths follow the 2D stroke widths (walk 2, run 2.75, evasion 1.75). */
const CONTOUR_BAND: Readonly<
  Record<IMovementBandEdge['kind'], readonly [number, number]>
> = {
  run: [0, 0.088],
  walk: [0.1, 0.164],
  evasion: [0, 0.056],
};
/** Inset so a tint never covers the terrain outline at the hex rim. */
const TINT_RADIUS = 0.96;
const APOTHEM = Math.sqrt(3) / 2;
const TAN_30 = 1 / Math.sqrt(3);

export interface IBandGeometry {
  /** Tint triangles (xyz) and per-vertex rgb. */
  readonly tintPositions: readonly number[];
  readonly tintColours: readonly number[];
  /** Contour triangles (xyz) and per-vertex rgb. */
  readonly contourPositions: readonly number[];
  readonly contourColours: readonly number[];
}

export function hexColourToRgb(
  colour: string,
): readonly [number, number, number] {
  const n = Number.parseInt(colour.replace('#', '').slice(0, 6), 16);
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
}

const surface = (hex: IBoardHex3D): number => hex.waterSurfaceY ?? hex.topY;

export function buildBandGeometry(
  board: IBoard3D,
  cells: readonly IMovementBandCell[],
): IBandGeometry {
  const tintPositions: number[] = [];
  const tintColours: number[] = [];
  const contourPositions: number[] = [];
  const contourColours: number[] = [];

  for (const cell of cells) {
    const hex = board.byKey.get(coordToKey(cell.hex));
    if (!hex) continue;
    const top = surface(hex);
    const tint = hexColourToRgb(BAND_TINT_COLOURS[cell.mode]);
    const y = top + BAND_TINT_LIFT;
    for (let k = 0; k < 6; k += 1) {
      const a = (Math.PI / 3) * k;
      const b = (Math.PI / 3) * (k + 1);
      tintPositions.push(
        hex.world.x,
        y,
        hex.world.z,
        hex.world.x + Math.cos(a) * TINT_RADIUS,
        y,
        hex.world.z + Math.sin(a) * TINT_RADIUS,
        hex.world.x + Math.cos(b) * TINT_RADIUS,
        y,
        hex.world.z + Math.sin(b) * TINT_RADIUS,
      );
      tintColours.push(...tint, ...tint, ...tint);
    }
    for (const edge of cell.edges) {
      edgeStrip(
        contourPositions,
        contourColours,
        hex,
        edge.neighbor,
        top + BAND_CONTOUR_LIFT + (edge.kind === 'evasion' ? EVASION_LIFT : 0),
        CONTOUR_BAND[edge.kind],
        hexColourToRgb(BAND_CONTOUR_COLOURS[edge.kind]),
      );
    }
  }
  return { tintPositions, tintColours, contourPositions, contourColours };
}

/**
 * Strip parallel to the edge shared with `neighbor`, between `band[0]` and
 * `band[1]` in from that edge. Each end sits on a centre-to-corner ray: a line
 * `inset` in from the edge spans half-length 1/2 - inset * tan(30deg).
 */
function edgeStrip(
  positions: number[],
  colours: number[],
  hex: IBoardHex3D,
  neighbor: IHexCoordinate,
  y: number,
  band: readonly [number, number],
  rgb: readonly [number, number, number],
): void {
  const other = hexToWorld(neighbor);
  const dx = other.x - hex.world.x;
  const dz = other.z - hex.world.z;
  const length = Math.hypot(dx, dz);
  if (!length) return;
  const ux = dx / length;
  const uz = dz / length;
  const along = (inset: number, side: 1 | -1) => {
    const half = (0.5 - inset * TAN_30) * side;
    return [
      hex.world.x + ux * (APOTHEM - inset) - uz * half,
      y,
      hex.world.z + uz * (APOTHEM - inset) + ux * half,
    ] as const;
  };
  const [outerInset, innerInset] = band;
  const outerA = along(outerInset, 1);
  const outerB = along(outerInset, -1);
  const innerB = along(innerInset, -1);
  const innerA = along(innerInset, 1);
  positions.push(
    ...outerA,
    ...outerB,
    ...innerB,
    ...outerA,
    ...innerB,
    ...innerA,
  );
  for (let i = 0; i < 6; i += 1) colours.push(...rgb);
}
