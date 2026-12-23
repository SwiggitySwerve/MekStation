/**
 * Plates, saddles and launchers sculpted in seat
 * coordinates, and the longer heel behind a drawn gun.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IEmptyCoverSpec,
  IPodFace,
  ISeatHardpoint,
  ISeatSaddle,
} from '../miniatureHierarchy/hardpoints';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';
import type { MechPartGroup } from '../tabletop/mechKitParts';
import type { IMiniatureSurface } from './format';
import type { ModuleStyle } from './weapons';

import {
  applyFrame,
  cross,
  dot,
  rotation,
  type FrameVec3,
} from '../miniatureHierarchy/frames';
import { cutCapDepth, GunSide } from '../miniatureHierarchy/hardpoints';
import { podOffset, podPanels } from '../miniatureHierarchy/podProfile';
import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { FACE_RIM, isLauncherStyle, podFaceGrid } from './weapons/layout';
import { launcherRegion, podCellGeometry } from './weapons/podCellGeometry';
import { cellGrid, MIN_PITCH } from './weapons/rackCells';
import { cells, face } from './weapons/racks';

/** The corners of a drawn gun in its own axes. */
interface IBox {
  readonly lo: FrameVec3;
  readonly hi: FrameVec3;
}

/** On a splayed pair, straight extrusion crosses the centerline behind
 * the lip. Compress only that inner strip, preserving the entire front rim
 * and all bore centers. The same join survives a weapon or section loss. */
export function joinedPlate(f: Sculpt, seat: ISeatHardpoint): Sculpt {
  const pod = seat.podFace;
  if (!pod?.profile?.centerSeam) return f;
  const { rest } = seat.anchor;
  const sign = Math.sign(rest.origin[0]);
  const right = rotation(rest)[0][0];
  if (sign * rest.forward[0] <= 0 || right <= 0.5) return f;
  return f.map('center-seam', ([x, y, z]) => {
    const lip = (sign * applyFrame(rest, [x, pod.front, z])[0]) / rest.scale;
    const inward = sign * rest.forward[0] * (pod.front - y);
    // Leave at least half of the original clearance. A hard clamp would
    // collapse adjacent vertices and leave degenerate triangles.
    const shift = Math.max(0, inward - lip / 2);
    return [x + (sign * shift) / right, y, z];
  });
}

export function cover(
  f: Sculpt,
  spec: IEmptyCoverSpec,
  front: number,
  profile?: IPodFace['profile'],
): void {
  const { width, height, depth, material } = spec;
  if (profile) {
    for (const [i, panel] of podPanels(profile).entries()) {
      const rows = [front - depth, front].map((y) =>
        panel.map(([x, z]) => [x, y + podOffset(profile.ramp, z), z] as const),
      );
      f.loft(i ? 'insert-upper' : 'insert', material ?? M.Armor, rows, true);
    }
    return;
  }
  const edge = Math.min(0.06, width * 0.15, depth * 0.15, height * 0.15);
  f.block(
    'cover',
    material ?? M.Armor,
    [0, front - depth / 2, 0],
    [width, depth, height],
    edge,
    0.08,
  );
}

/** Keep the reviewed contact surface against the forearm. Extend the
 * saddle in to the bore axis so it also supports a narrower replacement. */
export function saddle(f: Sculpt, { center, size }: ISeatSaddle): void {
  const [x, y, z] = center;
  const [w, d, h] = size;
  const edge = x + (Math.sign(x) * w) / 2;
  f.block(
    'saddle',
    M.Frame,
    [edge / 2, y, z],
    [Math.abs(edge), d, h],
    0.06,
    0.05,
  );
}

/** The bracket of a gun on its side reaches this far into the armor. */
const BRACKET_BITE = 0.3;

/** Where a gun stands which lies on the armor with one side, from its point:
 * that side on the point, the middle level with it, the muzzle at `front`. */
export function sideRest(
  { lo, hi }: IBox,
  side: GunSide,
  front: number,
): FrameVec3 {
  const [x, z] = [-(lo[0] + hi[0]) / 2, -(lo[2] + hi[2]) / 2];
  const y = front - hi[1];
  if (side === GunSide.Bottom) return [x, y, -lo[2]];
  return [side === GunSide.Left ? -lo[0] : -hi[0], y, z];
}

/** A block from the middle of such a gun into the armor. It is shorter and
 * narrower than the gun, so that it shows only where the armor falls away. */
export function sideBracket(
  f: Sculpt,
  { lo, hi }: IBox,
  side: GunSide,
  front: number,
): void {
  const [width, length, height] = [0, 1, 2].map((d) => hi[d] - lo[d]);
  // From behind the casing to the middle, clear of the back of the gun.
  const y = front - length * 0.675;
  const deep = (side === GunSide.Bottom ? height : width) / 2 + BRACKET_BITE;
  const out = deep / 2 - BRACKET_BITE;
  const [center, size]: [FrameVec3, FrameVec3] =
    side === GunSide.Bottom
      ? [
          [0, y, out],
          [width / 3, length * 0.35, deep],
        ]
      : [
          [side === GunSide.Left ? out : -out, y, 0],
          [deep, length * 0.35, height / 3],
        ];
  f.block('bracket', M.Frame, center, size, 0.06, 0.05);
}

/** A plate set back less than this share of a tube's clear width reads as
 * flush, so it takes the armor color to keep the dark tubes visible. A third
 * is above the Orion rack that lost them (0.223), and no classic rack lies
 * between 0.313 and 0.352 of the mouth at either level. */
const FLUSH_RECESS = 1 / 3;

/** Scale of the rim on a face with very narrow cells, so that it never closes
 * the bores. */
const rimScale = (width: number, height: number) => Math.min(1, width, height);

/** Half of a plain bay, and its middle in the seat's coordinates. */
interface IHalfFace {
  readonly at: FrameVec3;
  readonly pod: IPodFace;
}

/** Two equal launchers on one plain bay each take half of its face: side by
 * side, else one above the other. None where the table's tubes have no room
 * inside the rims of both halves. */
export function pairedFaces(
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  mouthSize: number | undefined,
): readonly IHalfFace[] | undefined {
  const [style, other] = styles;
  const pod = seat.podFace;
  if (styles.length !== 2 || style !== other || !isLauncherStyle(style)) return;
  // A graded launcher is tilted about its own contact, which a pair has not.
  if (seat.launcherGrade !== undefined) return;
  if (!pod || pod.profile || mouthSize === undefined) return;
  const { width, height } = pod;
  const region = launcherRegion(seat.location);
  const half = [
    { ...pod, width: width / 2 },
    { ...pod, height: height / 2 },
  ].find(({ width: w, height: h }) => {
    const { openings, columns } = podFaceGrid(style, region, w, h);
    const rim = 2 * FACE_RIM * rimScale(w, h);
    const room = { width: w - rim, height: h - rim };
    const { step } = cellGrid({ n: openings, cols: columns, ...room });
    return step >= mouthSize / MIN_PITCH;
  });
  if (!half) return;
  const [x, z] = [(width - half.width) / 2, (height - half.height) / 2];
  return [
    { at: [-x, 0, z], pod: half },
    { at: [x, 0, -z], pod: half },
  ];
}

/** The pod already provides the launcher box. A plate replaces its face.
 * The core must reach the armor even with tiny, shallow tube openings. */
export function launcher(
  f: Sculpt,
  style: ModuleStyle,
  seat: ISeatHardpoint,
  pod: IPodFace,
  mouthSize?: number,
): void {
  const region = launcherRegion(seat.location);
  const { width, height, front } = pod;
  if (pod.profile && seat.emptyCover) {
    const geometry = podCellGeometry(
      pod,
      seat.emptyCover.depth,
      style,
      region,
      mouthSize,
    );
    if (!geometry)
      throw Error('No clear launcher layout for ' + seat.id + ' ' + style);
    const { plate, mouth, recess } = geometry;
    cover(
      f,
      {
        ...seat.emptyCover,
        material: recess < mouth * FLUSH_RECESS ? M.Armor : M.Frame,
        depth: seat.emptyCover.depth - recess,
      },
      front - recess,
      plate,
    );
    launcherSleeves(f, front, geometry);
    return;
  }
  const { openings, columns } = podFaceGrid(style, region, width, height);
  const scale = rimScale(width, height);
  const plate =
    scale === 1 ? f : f.map('rim', ([x, y, z]) => [x * scale, y, z * scale]);
  const room =
    pod.cutCap && seat.emptyCover
      ? cutCapDepth(front, seat.emptyCover.depth)
      : undefined;
  face(
    plate,
    openings,
    columns,
    width / scale,
    height / scale,
    front,
    false,
    seat.emptyCover?.depth,
    // Allow for Float32 rounding along a steep tapered return. The outer
    // plate, heel contact and bore centers keep their measured positions.
    room === undefined
      ? undefined
      : room - Math.min(room / 2, 0.001 / seat.anchor.rest.scale),
    mouthSize === undefined ? undefined : mouthSize / scale,
  );
}

/** The back face of a drawn gun carried straight into the armor: a support
 * in the gun's own outline, so the gun keeps its size and place. It is open
 * toward the gun, whose back closes it. */
export function heelSurface(
  gun: readonly IMiniatureSurface[],
  forward: FrameVec3,
  depth: number,
  group: MechPartGroup,
): IMiniatureSurface {
  const triangles = gun.flatMap(({ positions, indices }) =>
    Array.from({ length: indices.length / 3 }, (_, t) =>
      [0, 1, 2].map((k): FrameVec3 => {
        const n = indices[t * 3 + k] * 3;
        return [positions[n], positions[n + 1], positions[n + 2]];
      }),
    ),
  );
  const back = triangles
    .flat()
    .reduce((low, p) => Math.min(low, dot(p, forward)), Infinity);
  const face = triangles.filter((corners) =>
    corners.every((p) => dot(p, forward) - back < 1e-4),
  );
  const key = (p: FrameVec3) => p.map((v) => Math.round(v * 1000)).join();
  const outline = new Map<string, readonly [FrameVec3, FrameVec3]>();
  for (const [a, b, c] of face)
    for (const [m, n] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      // An edge shared by two triangles is inside the outline.
      if (!outline.delete(key(n) + '/' + key(m)))
        outline.set(key(m) + '/' + key(n), [m, n]);
    }
  const sunk = ([x, y, z]: FrameVec3): FrameVec3 => [
    x - forward[0] * depth,
    y - forward[1] * depth,
    z - forward[2] * depth,
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const add = (normal: FrameVec3, ...corners: FrameVec3[]) => {
    for (const corner of corners) {
      positions.push(...corner);
      normals.push(...normal);
    }
  };
  const rear: FrameVec3 = [-forward[0], -forward[1], -forward[2]];
  for (const corners of face) add(rear, ...corners.map(sunk));
  for (const [m, n] of Array.from(outline.values())) {
    const side = cross(forward, [n[0] - m[0], n[1] - m[1], n[2] - m[2]]);
    const length = Math.hypot(...side);
    // An edge from a point to itself has no wall.
    if (!length) continue;
    const normal: FrameVec3 = [
      side[0] / length,
      side[1] / length,
      side[2] / length,
    ];
    add(normal, m, n, sunk(n), m, sunk(n), sunk(m));
  }
  return {
    group,
    material: M.Frame,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
  };
}

export function launcherSleeves(
  f: Sculpt,
  front: number,
  geometry: NonNullable<ReturnType<typeof podCellGeometry>>,
): void {
  const { diameter, depthScale, grid, plate, measured } = geometry;
  // Shearing along the bore preserves its firing direction. A rigid
  // rotation would point the entire rack along the casing normal.
  const bank = plate.ramp
    ? f.map('ramp', ([x, y, z]) => [x, y + podOffset(plate.ramp, z), z])
    : f;
  const sleeves =
    depthScale < 1
      ? bank.map('shallow', ([x, y, z]) => [
          x,
          front + (y - front) * depthScale,
          z,
        ])
      : bank;
  for (const [i, { x, z, extension = 0, maxBoreDepth }] of grid.entries()) {
    cells(sleeves.frame('well-' + i, [x, 0, z]), {
      n: 1,
      cols: 1,
      width: diameter,
      height: diameter,
      depth: front + extension,
      extension,
      corner: diameter / 2,
      boreRadius: measured?.[i].radius,
      // Clearance is in final seat units. Undo the outer sleeve's
      // axial scale so the inner wall is shortened only once.
      maxBoreDepth:
        maxBoreDepth === undefined ? undefined : maxBoreDepth / depthScale,
      boreSlope: plate.boreSlope && [
        plate.boreSlope[0] * depthScale,
        plate.boreSlope[1] * depthScale,
      ],
    });
  }
}
