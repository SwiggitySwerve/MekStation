/**
 * Round launcher cells: their proportions, outline and sculpting.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */

import {
  M,
  type P,
  type Sculpt,
  type XY,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

const { Frame: graphite, Weapon: steel } = M;

/** Full distance from the lip to the heel, in cell widths. */
export const CELL_DEPTH = 0.52;

/** Straight cavity stations. Depths use cell widths, radii use the mouth. */
export const CELL_BEVEL_DEPTH = 0.047;
export const CELL_BEVEL_RADIUS = 0.899;
export const CELL_RETURN_DEPTH = 0.448;
export const CELL_RETURN_RADIUS = 0.875;
const END_INSET = 0.317;
export const CELL_END_DEPTH = (1 - END_INSET) * CELL_DEPTH;
export const CELL_END_RADIUS = 0.9;

/** Radius of a tube over the width of its cell: where nothing was measured,
 * and the widest one that leaves a steel lip. */
export const DEFAULT_BORE = 0.394;
const WIDEST_BORE = 0.48;

/** A tube's clear width over the distance to the next tube center. */
export const MIN_PITCH = 2 * WIDEST_BORE;

/** Preserve a printed opening where it fits, with a thin steel lip. */
export function cellBoreRadius(step: number, measured?: number): number {
  return measured === undefined
    ? step * DEFAULT_BORE
    : Math.min(measured, step * WIDEST_BORE);
}

export function cellSideCount(close: boolean): number {
  return close ? 16 : 8;
}

/** Radius at each change in the visible return wall. On the board the
 * steel just outside the dark floor can be deeper than the floor itself. */
export function cellCavity(
  close: boolean,
): readonly { readonly radius: number; readonly depth: number }[] {
  const rim = { radius: 1, depth: 0 };
  const bevel = close
    ? { radius: CELL_BEVEL_RADIUS, depth: CELL_BEVEL_DEPTH }
    : rim;
  const slope =
    (CELL_RETURN_DEPTH - bevel.depth) / (bevel.radius - CELL_RETURN_RADIUS);
  const radius = Math.min(
    CELL_END_RADIUS,
    bevel.radius - (CELL_END_DEPTH - bevel.depth) / slope,
  );
  const end = { radius, depth: bevel.depth + slope * (bevel.radius - radius) };
  return close ? [rim, bevel, end] : [rim, end];
}

export interface ICells {
  readonly n: number;
  readonly cols: number;
  readonly width: number;
  readonly height: number;
  readonly depth?: number;
  /** Extra sleeve length behind a raised mouth so it still meets the plate. */
  readonly extension?: number;
  readonly split?: boolean;
  /** Corner radius of the whole face; 0 keeps square corners. */
  readonly corner?: number;
  /** Actual mouth radius measured on a matching printed bank. */
  readonly boreRadius?: number;
  /** Depth available for the inside of a straight bore, measured from its lip. */
  readonly maxBoreDepth?: number;
  /** Keep the lip bevel on a rectangular insert when space permits. */
  readonly preserveBevel?: boolean;
  /** Offset per unit of depth in this cell's local frame. */
  readonly boreSlope?: XY;
}

/** A point of a `w` by `h` rectangle pulled onto its rounded corner of
 * radius `r`, when it lies beyond the corner's arc. */
function rounded([x, z]: XY, w: number, h: number, r: number): XY {
  const cx = w / 2 - r,
    cz = h / 2 - r;
  const dx = Math.abs(x) - cx,
    dz = Math.abs(z) - cz;
  const d = Math.hypot(dx, dz);
  if (dx <= 0 || dz <= 0 || d <= r) return [x, z];
  return [
    Math.sign(x) * (cx + (dx * r) / d),
    Math.sign(z) * (cz + (dz * r) / d),
  ];
}

/** The outline of a `w` by `h` section with corners of radius `r`,
 * counter-clockwise in x and z, with `steps` facets per corner. A short
 * land either side of each corner keeps the flat sides evenly shaded. */
export function roundedSection(
  w: number,
  h: number,
  r: number,
  steps: number,
): XY[] {
  const land = 0.03;
  const out: XY[] = [];
  for (const [q, sx, sz] of [
    [0, 1, 1],
    [1, -1, 1],
    [2, -1, -1],
    [3, 1, -1],
  ] as const) {
    const at = (a: number, along: number): XY => [
      sx * (w / 2 - r) + r * Math.cos(a) - along * Math.sin(a),
      sz * (h / 2 - r) + r * Math.sin(a) + along * Math.cos(a),
    ];
    const a0 = (q * Math.PI) / 2,
      a1 = ((q + 1) * Math.PI) / 2;
    out.push(at(a0, -land));
    for (let j = 0; j <= steps; j++)
      out.push(at(a0 + (a1 - a0) * (j / steps), 0));
    out.push(at(a1, land));
  }
  return out;
}

/** The printed sleeve and the clearance test share the same cell centers. */
export function cellGrid({ n, cols, width, height, split }: ICells): {
  rows: number;
  step: number;
  at(i: number): {
    row: number;
    col: number;
    used: number;
    x: number;
    z: number;
  };
} {
  const rows = Math.ceil(n / cols);
  const step = Math.min((width - (split ? 0.23 : 0)) / cols, height / rows);
  function at(i: number) {
    const row = Math.floor(i / cols),
      col = i % cols,
      used = Math.min(cols, n - row * cols);
    const x =
      (col - (used - 1) * 0.5) * step +
      (split ? (col < cols / 2 ? -0.1 : 0.1) : 0);
    const z = ((rows - 1) * 0.5 - row) * step;
    return { row, col, used, x, z };
  }
  return { rows, step, at };
}

/** One face of `n` round bores in `cols` columns; the square outer edges
 * of neighbouring cells meet, so the face is one fused plate. */
export function cells(
  f: Sculpt,
  {
    n,
    cols,
    width,
    height,
    depth = 0,
    split = false,
    corner = 0,
    boreRadius,
    maxBoreDepth,
    preserveBevel,
    boreSlope,
    extension = 0,
  }: ICells,
): void {
  const { rows, step, at } = cellGrid({ n, cols, width, height, split });
  const r = cellBoreRadius(step, boreRadius);
  // Bring the return and dark floor forward together. The outer wall
  // still reaches the original heel, even beneath a raised tube.
  const fraction =
    maxBoreDepth === undefined
      ? 1
      : Math.min(1, maxBoreDepth / (step * CELL_RETURN_DEPTH));
  const front = depth;
  const count = cellSideCount(f.close);
  const ring = Array.from(
    { length: count },
    (_, j): XY => [
      Math.cos((2 * Math.PI * j) / count),
      Math.sin((2 * Math.PI * j) / count),
    ],
  );
  for (let i = 0; i < n; i++) {
    const { row, col, used, x, z } = at(i);
    const back = front - step * CELL_DEPTH;
    // The square outer edges meet the next cell. The round return makes an actual hole.
    const perimeter = (y: number) =>
      ring.map(([u, v]): P => {
        const t = Math.max(Math.abs(u), Math.abs(v));
        const h =
          row === 0 && v > 0
            ? height / 2 - z
            : row === rows - 1 && v < 0
              ? height / 2 + z
              : step / 2;
        const w =
          col === 0 && u < 0
            ? width / 2 + x
            : col === used - 1 && u > 0
              ? width / 2 - x
              : step / 2;
        const point: XY = [x + (u * w) / t, z + (v * h) / t];
        const [px, pz] = corner ? rounded(point, width, height, corner) : point;
        return [px, y, pz];
      });
    const loop = (depth: number, radius: number, axial = fraction) =>
      ring.map(
        ([u, v]): P => [
          x + r * radius * u,
          front - step * depth * axial,
          z + r * radius * v,
        ],
      );
    const stations = [
      perimeter(back - extension),
      perimeter(front),
      loop(0, 1),
    ];
    if (boreSlope) {
      // Keep the rim and outer sleeve on the measured face. Only the
      // tapered cavity passes obliquely through it. Even at slope 0.6
      // both returns fit within the inscribed octagon of the mouth.
      const drill = (depth: number, radius: number) =>
        ring.map(
          ([u, v]): P => [
            x + r * (radius * u - depth * boreSlope[0]),
            front - r * depth,
            z + r * (radius * v - depth * boreSlope[1]),
          ],
        );
      f.loft('lip/' + i, steel, [...stations, drill(0.7, 0.48)], true);
      f.loft(
        'well/' + i,
        graphite,
        [drill(0.72, 0.48), drill(0.65, 0.53)],
        true,
      );
      continue;
    }
    if (f.close) {
      // Compressing the first bevel can smooth it into the front plate.
      const axial =
        preserveBevel && fraction * CELL_END_DEPTH > CELL_BEVEL_DEPTH
          ? 1
          : fraction;
      stations.push(loop(CELL_BEVEL_DEPTH, CELL_BEVEL_RADIUS, axial));
    }
    stations.push(loop(CELL_RETURN_DEPTH, CELL_RETURN_RADIUS));
    f.loft('lip/' + i, steel, stations, true);
    const end =
      fraction === 1
        ? back + END_INSET * step * CELL_DEPTH
        : front - step * CELL_END_DEPTH * fraction;
    // A dark, recessed end wall stays visibly below the front of the ring.
    f.lathe(
      'well/' + i,
      graphite,
      [x, back - extension - 0.005, z],
      [x, end, z],
      [
        [0, r * CELL_END_RADIUS],
        [1, r * CELL_END_RADIUS],
      ],
      count,
    );
  }
}
