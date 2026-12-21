/**
 * Locate a staggered bank beside the visor by sectioning the converted
 * armor from behind. These are fitted cover dimensions, not weapon IDs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { Uv2 } from '@/components/gameplay/miniatureHierarchy/planarClip';

import { rimClearance } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { frontFace, sliceHardware } from './stripCandidates';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  type IStripMesh,
} from './stripMesh';

// This is the search plane for a pitched breastplate. A positive match
// does not establish the original firing axes of the molded weapons.
const normal = new Vector3(0, 1, 0.4).normalize();
const up = new Vector3(0, -normal.z, normal.y);

function scan(body: readonly IMiniatureSurface[]) {
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const { height } = galleryBounds(body);
  const raw = stripMesh(body, G.Upper);
  const positions = raw.positions.slice();
  const p = new Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    p.fromArray(positions, i);
    positions[i + 1] = p.dot(normal);
    positions[i + 2] = p.dot(up);
  }
  const mesh: IStripMesh = {
    ...raw,
    positions,
    shells: raw.shells.map((s) => ({
      ...s,
      hi: [s.hi[0], normal.dot(new Vector3(...s.hi)), s.hi[2]],
    })),
  };
  const center = new Vector3(...eye.lo).lerp(new Vector3(...eye.hi), 0.5);
  const level = center.dot(up);
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  const section = (step: number) => {
    const depth = center.dot(normal) - (step * height) / 1000;
    // Cutting toward the back separates blind pockets from the connected
    // engine shell. Reject extra holes, protected faces and split banks.
    const pieces = sliceHardware(mesh, -depth, -1, eligible).filter(
      ({ lo, hi }) =>
        hi[0] < eye.lo[0] &&
        lo[0] > eye.lo[0] - height * 0.16 &&
        lo[2] > level - height * 0.14 &&
        hi[2] < level + height * 0.05 &&
        hi[1] - lo[1] > height * 0.003,
    );
    if (
      pieces.length !== 9 ||
      pieces.some(
        (p) => p.protected || p.shell !== pieces[0].shell || p.crossings < 3,
      )
    )
      return;
    const pockets = pieces.map(({ ring: { lo, hi } }) => ({
      x: (lo[0] + hi[0]) / 2,
      z: (lo[2] + hi[2]) / 2,
      width: hi[0] - lo[0],
      height: hi[2] - lo[2],
    }));
    if (
      pockets.some(
        (p) =>
          Math.max(p.width, p.height) > height * 0.025 ||
          Math.min(p.width, p.height) < height * 0.004,
      )
    )
      return;
    return { pockets, shell: pieces[0].shell };
  };
  return { mesh, height, section };
}

type Scan = NonNullable<ReturnType<typeof scan>>;
type Pockets = NonNullable<ReturnType<Scan['section']>>;

function samePockets(a: Pockets, b: Pockets, tolerance: number) {
  const paired = new Set<number>();
  for (const p of a.pockets) {
    const i = b.pockets.findIndex(
      (q) => Math.hypot(p.x - q.x, p.z - q.z) < tolerance,
    );
    if (i < 0 || paired.has(i)) return false;
    paired.add(i);
  }
  return true;
}

/** Keep an uninterrupted run of cross-sections in both models. A single
 * deep slice can split the floor of a decimated well into two islands. */
function pairedSection(a: Scan, b: Scan) {
  const matches: { studio: Pockets; board: Pockets }[] = [];
  const size = Math.min(a.height, b.height);
  for (let i = 9; i <= 29; i++) {
    const studio = a.section(i);
    const board = studio && b.section(i);
    if (!studio || !board || !samePockets(studio, board, size * 0.004)) {
      if (matches.length) break;
      continue;
    }
    matches.push({ studio, board });
  }
  if (matches.length >= 3) return matches[Math.floor(matches.length / 2)];
}

export interface ICheekPlate {
  readonly at: FrameVec3;
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  readonly outline: readonly Uv2[];
  readonly width: number;
  readonly height: number;
  readonly relief: number;
  readonly shieldClearance: number;
}

export interface ICheekBank {
  readonly studio: ICheekPlate;
  readonly board: ICheekPlate;
}

export function cheekPockets(
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
): ICheekBank | undefined {
  const a = scan(high),
    b = scan(low);
  if (!a || !b) return;
  const paired = pairedSection(a, b);
  if (!paired) return;
  const both = [...paired.studio.pockets, ...paired.board.pockets];
  const left = Math.min(...both.map((p) => p.x - p.width / 2));
  const right = Math.max(...both.map((p) => p.x + p.width / 2));
  const bottom = Math.min(...both.map((p) => p.z - p.height / 2));
  const top = Math.max(...both.map((p) => p.z + p.height / 2));
  const span = right - left,
    rise = top - bottom;
  if (
    span < a.height * 0.04 ||
    span > a.height * 0.06 ||
    rise < 1.8 * span ||
    rise > 2.4 * span
  )
    return;
  // Bound the diagonal ends by the projected extent of each opening.
  // Leave one thin web around every edge and bevel the two sharp tips.
  const pad = span / 13;
  const x0 = left - pad,
    x1 = right + pad,
    z0 = bottom - pad,
    z1 = top + pad;
  const reach = (p: (typeof both)[number]) =>
    Math.hypot(p.width, p.height) / 2 + pad * Math.SQRT2;
  const first = Math.min(...both.map((p) => p.x + p.z - reach(p)));
  const last = Math.max(...both.map((p) => p.x + p.z + reach(p)));
  if (
    first <= x0 + z0 ||
    first >= x1 + z0 - pad ||
    last >= x1 + z1 ||
    last <= x0 + z1 + pad
  )
    return;
  const outline: Uv2[] = [
    [x0, first - x0],
    [first - z0, z0],
    [x1 - pad, z0],
    [x1, z0 + pad],
    [x1, last - x1],
    [last - z1, z1],
    [x0 + pad, z1],
    [x0, z1 - pad],
  ];
  let crest = -Infinity;
  for (const {
    mesh: { positions: p },
  } of [a, b])
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < x0 || p[i] > x1 || p[i + 2] < z0 || p[i + 2] > z1) continue;
      if (rimClearance(outline, p[i], p[i + 2]) > 0)
        crest = Math.max(crest, p[i + 1]);
    }
  if (!Number.isFinite(crest)) return;
  // The center of the bank is itself a hole. Seek the closest solid
  // web that both meshes expose at the same projected coordinates.
  let best:
    | { score: number; x: number; z: number; high: number; low: number }
    | undefined;
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      const x = (left + right) / 2 + i * pad * 0.75,
        z = (bottom + top) / 2 + j * pad * 0.75;
      const p = frontFace(a.mesh, undefined, x, z, 1),
        q = frontFace(b.mesh, undefined, x, z, 1);
      if (
        p.shell !== paired.studio.shell ||
        q.shell !== paired.board.shell ||
        a.mesh.protectedFaces.has(p.triangle!) ||
        b.mesh.protectedFaces.has(q.triangle!)
      )
        continue;
      const gap = Math.abs(p.depth - q.depth),
        drop = crest - Math.min(p.depth, q.depth);
      if (gap > pad / 4 || drop > pad || Math.max(p.depth, q.depth) > crest)
        continue;
      const score = Math.hypot(i, j) * pad * 0.75 + 2 * gap + drop;
      if (!best || score < best.score)
        best = { score, x, z, high: p.depth, low: q.depth };
    }
  if (!best) return;
  const { x, z } = best;
  // The anchor sits on a lower web. Use the highest retained armor on
  // either print to bound the recess, allowing for float32 rounding.
  const aboveCrest = pad * 1.35;
  const shieldClearance = aboveCrest - 2e-5;
  if (shieldClearance <= 0) return;
  const plate = (d: number): ICheekPlate => ({
    at: new Vector3(x, 0, 0)
      .addScaledVector(normal, d)
      .addScaledVector(up, z)
      .toArray(),
    forward: normal.toArray(),
    up: up.toArray(),
    width: x1 - x0,
    height: z1 - z0,
    relief: crest + aboveCrest - d,
    shieldClearance,
    outline: outline.map(([u, v]) => [u - x, v - z]),
  });
  return { studio: plate(best.high), board: plate(best.low) };
}
