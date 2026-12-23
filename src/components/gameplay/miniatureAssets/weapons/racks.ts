/**
 * Missile racks and launcher face plates for weapons and pod housings.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IPodWell } from '@/components/gameplay/miniatureHierarchy/podProfile';

import {
  M,
  type Sculpt,
  type XY,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { plate, polygon, screw, type IModuleOptions } from './guns';
import { FACE_CHEEK_INSET, FACE_RIM } from './layout';
import { LAUNCHERS } from './rackVariants';
export { grenade, mortar } from './rackVariants';

import {
  CELL_RETURN_DEPTH,
  cellCavity,
  cellGrid,
  cells,
  MIN_PITCH,
} from './rackCells';
export {
  CELL_DEPTH,
  CELL_BEVEL_DEPTH,
  CELL_BEVEL_RADIUS,
  CELL_RETURN_DEPTH,
  CELL_RETURN_RADIUS,
  CELL_END_DEPTH,
  CELL_END_RADIUS,
  cellBoreRadius,
  MIN_PITCH,
  cellSideCount,
  cellCavity,
  type ICells,
  roundedSection,
  cells,
} from './rackCells';

const { Armor: blue, Frame: graphite, Weapon: steel } = M;

/** A table tube never shrinks: a face too small for its tubes grows. The
 * frame stands outside the tubes, or its bars would cross them. */
function faceRoom(
  n: number,
  cols: number,
  w: number,
  h: number,
  split: boolean,
  mouth?: number,
) {
  const pitch = (mouth ?? 0) / MIN_PITCH;
  const rows = Math.ceil(n / cols);
  const across = cols * pitch + (split ? 0.23 : 0),
    up = rows * pitch;
  if (mouth !== undefined) {
    w = Math.max(w, across + 2 * FACE_RIM);
    h = Math.max(h, up + 2 * FACE_RIM);
  }
  const width = Math.max(w - 2 * FACE_RIM, across),
    height = Math.max(h - 2 * FACE_RIM, up);
  // From the front of the face to the shoulder of its core.
  const shoulder = Math.min(width / cols, height / rows) * 0.456;
  return { w, h, width, height, shoulder };
}

const CORE_DEPTH = 0.33;

/** The outer size of an unsplit face, and how far its core reaches back. */
export function faceSize(
  n: number,
  cols: number,
  w: number,
  h: number,
  mouth?: number,
): { readonly w: number; readonly h: number; readonly depth: number } {
  const room = faceRoom(n, cols, w, h, false, mouth);
  return { w: room.w, h: room.h, depth: room.shoulder + CORE_DEPTH };
}

/** A launcher face with `n` openings in `cols` columns, centred on the
 * plug. `split` divides the plate into two separately identified racks. */
export function face(
  f: Sculpt,
  n: number,
  cols: number,
  w: number,
  h: number,
  front: number,
  split: boolean,
  minimumDepth = 0,
  visibleDepth?: number,
  mouth?: number,
): void {
  const room = faceRoom(n, cols, w, h, split, mouth);
  const { width, height } = room;
  ({ w, h } = room);
  const shoulder = front - room.shoulder;
  plate(
    f,
    'core',
    graphite,
    Math.min(shoulder - CORE_DEPTH, front - minimumDepth),
    shoulder,
    w - 0.102,
    h - 0.102,
    0.181,
    0.039,
  );
  const end = front + 0.013;
  for (const side of [-1, 1]) {
    f.block(
      'cheek-' + side,
      steel,
      [side * (w * 0.5 - 0.074), (shoulder + end) * 0.5, 0],
      [0.145, end - shoulder + 0.101, h - FACE_CHEEK_INSET],
      0.03,
      0.12,
    );
    f.block(
      'lintel-' + side,
      steel,
      [0, (shoulder + end) * 0.5, side * (h * 0.5 - 0.068)],
      [w - 0.18, end - shoulder + 0.093, 0.135],
      0.025,
      0.11,
    );
    if (f.close)
      for (const k of [-1, 1])
        screw(
          f,
          'pin-' + side + '-' + k,
          (w * 0.5 - 0.19) * k,
          end + 0.045,
          side * (h * 0.5 - 0.073),
          0.04,
        );
  }
  if (split)
    f.block(
      'web',
      steel,
      [0, (shoulder + end) * 0.5, 0],
      [0.119, end - shoulder + 0.083, h - 0.175],
      0.01,
      0.07,
    );
  // A wide replacement on a shallow cut can reach the cap even with
  // every mouth clear. Limit the return against its deepest visible edge.
  const maxBoreDepth =
    visibleDepth === undefined
      ? undefined
      : (visibleDepth * CELL_RETURN_DEPTH) / cellCavity(f.close).at(-1)!.depth;
  cells(f, {
    n,
    cols,
    width,
    height,
    depth: front,
    split,
    maxBoreDepth,
    preserveBevel: visibleDepth !== undefined,
    boreRadius: mouth === undefined ? undefined : mouth / 2,
  });
}

export interface IRackShape {
  readonly n: number;
  readonly cols: number;
  readonly w: number;
  readonly h: number;
  readonly end: number;
}

export function rack(f: Sculpt, options: IModuleOptions): void {
  const launcher = LAUNCHERS[options.variant ?? ''];
  if (launcher) return launcher(f, options);
  rackBody(f, rackShape(options));
}

/** Proportions of a plain LRM or SRM box rack of a rating. */
export function rackShape({ rating, variant }: IModuleOptions): IRackShape {
  const n = rating!;
  const short = variant === 'srm';
  const cols = short
    ? n === 2
      ? 2
      : n === 4
        ? 2
        : 3
    : n >= 15
      ? 5
      : n === 5
        ? 3
        : 4;
  const w = 3.95,
    h = short ? (n === 2 ? 1.77 : 2.75) : n === 20 ? 3.71 : 3.27;
  const end = short ? 4.21 + 0.138 * n : 5.55 + n * 0.113;
  return { n, cols, w, h, end };
}

function boxFace(w: number, h: number): XY {
  return [w - 0.033, h - 0.061];
}

/** Full circular sleeve clearance for an unsplit, plain box rack. */
export function rackSleeves({
  n,
  cols,
  w,
  h,
}: IRackShape): readonly IPodWell[] {
  const [width, height] = boxFace(w, h);
  const { step, at } = cellGrid({
    n,
    cols,
    width: width - 2 * FACE_RIM,
    height: height - 2 * FACE_RIM,
  });
  return Array.from({ length: n }, (_, i) => {
    const { x, z } = at(i);
    return { x, z, radius: step / 2 };
  });
}

/** The armoured box rack: gimbal, ribs, side housings, roof and face. */
export function rackBody(f: Sculpt, { n, cols, w, h, end }: IRackShape): void {
  plate(f, 'gimbal', steel, 0, 1.22, w * 0.635, h * 0.75, 0.25);
  plate(f, 'turntable', graphite, 0.78, 1.48, w * 0.86, h * 0.91, 0.21, 0.089);
  plate(f, 'box', graphite, 1.18, end - 0.44, w - 0.22, h - 0.18, 0.24, 0.085);
  plate(f, 'rear-rib', blue, 1.28, 1.69, w, h, 0.33, 0.056);
  plate(
    f,
    'front-rib',
    steel,
    end - 1.39,
    end - 0.82,
    w - 0.026,
    h - 0.035,
    0.28,
    0.05,
  );
  const depth = end - 1.62 - 1.23;
  const mid = 1.62 + 0.5 * depth;
  for (const side of [-1, 1]) {
    const panel = f.frame('housing' + side, [side * (w * 0.5 - 0.16), mid, 0], {
      yaw: side * 90,
    });
    // Outer normal points outwards. Die cut panel has a sloping rear corner.
    const outline = (
      [
        [-0.5 * depth + 0.34, -0.37 * h],
        [0.5 * depth - 0.09, -0.37 * h],
        [0.5 * depth, -0.3 * h],
        [0.5 * depth, 0.31 * h],
        [0.5 * depth - 0.15, 0.37 * h],
        [-0.5 * depth + 0.13, 0.37 * h],
        [-0.5 * depth, 0.3 * h],
        [-0.5 * depth, -0.37 * h + 0.37],
      ] as XY[]
    ).map(([x, z]): XY => [side * x, z]);
    panel.panel('skin', blue, outline, -0.118, 0.12, 0.058, 0);
    if (f.close) {
      const k = panel.frame('hatch', [side * depth * 0.101, -0.124, 0]);
      k.panel(
        'lip',
        graphite,
        polygon(depth * 0.54, h * 0.461, 0.126),
        0.022,
        -0.016,
        0.011,
        0,
      );
      k.panel(
        'panel',
        steel,
        polygon(depth * 0.497, h * 0.4, 0.091),
        -0.015,
        -0.037,
        0.009,
        0,
      );
      for (let j = 0; j < 4; j++) {
        const x = side * depth * (j - 1.5) * 0.09;
        k.panel(
          'louvre' + j,
          graphite,
          polygon(0.075, h * 0.28, 0.03).map(
            ([u, v]): XY => [x + u + side * v * 0.26, v],
          ),
          -0.033,
          -0.054,
          0.006,
          0,
        );
      }
    }
  }
  f.block(
    'roof',
    blue,
    [0, mid, h * 0.5 - 0.066],
    [w - 0.83, depth - 0.085, 0.121],
    0.041,
    0.09,
  );
  if (f.close)
    for (const s of [-1, 1])
      f.block(
        'track' + s,
        steel,
        [s * (w * 0.5 - 0.78), mid, h * 0.5 + 0.031],
        [0.135, depth + 0.075, 0.127],
        0.036,
        0.04,
      );
  face(f, n, cols, ...boxFace(w, h), end, false);
}

// ---------------------------------------------------------------------------
// Launcher variants drawn on the same box rack. One opening per missile the
// rating fires; a Thunderbolt fires one large missile.
// ---------------------------------------------------------------------------
