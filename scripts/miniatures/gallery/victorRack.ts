/**
 * The Victor 9B has no single raised lip. Both meshes retain the four
 * blind floors even where the low-detail web has merged with the edge.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  isPodProfile,
  rimClearance,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { ICappedRack } from './cappedRack';
import type { ILauncherOutline } from './launcherOutline';
import type { IRemoval, IStripResult } from './types';

import { launcherLiftLimit, lipHeight } from './launcherClearance';
import { distance } from './seats';

function average(points: readonly Vector3[]) {
  return points
    .reduce((sum, p) => sum.add(p), new Vector3())
    .divideScalar(points.length);
}

/** Use the center of area of the full rim. A mean of its decimated points
 * would bias the roll toward the side with more surviving vertices. */
function grid({ forward, holes }: ICappedRack) {
  const normal = new Vector3(...forward);
  const cells = holes.map(({ mouth, rim, radius }) => {
    const mid = new Vector3(...mouth),
      sum = new Vector3();
    let area = 0;
    for (const [i, point] of rim.entries()) {
      const a = new Vector3(...point).sub(mid),
        b = new Vector3(...rim[(i + 1) % rim.length]).sub(mid);
      const weight = normal.dot(a.clone().cross(b));
      area += weight;
      sum.addScaledVector(a.add(b), weight / 3);
    }
    return { center: mid.addScaledVector(sum, 1 / area), radius };
  });
  const center = average(cells.map((c) => c.center));
  const top = cells.filter((c) => c.center.z > center.z);
  if (top.length !== 2) return;
  const up = average(top.map((c) => c.center))
    .sub(center)
    .projectOnPlane(normal)
    .normalize();
  const right = normal.clone().cross(up);
  const wells = cells.map(({ center: p, radius }) => {
    const local = p.clone().sub(center);
    return { x: local.dot(right), z: local.dot(up), radius };
  });
  // Four identical cells in a square. Preserve each measured bore,
  // reserving half a pitch on either side of each outer row.
  const w = wells.reduce((s, p) => s + Math.abs(p.x), 0) / 2;
  const h = wells.reduce((s, p) => s + Math.abs(p.z), 0) / 2;
  if (
    !(
      w > 0 &&
      Math.abs(h / w - 1) < 0.02 &&
      wells.every(
        (p) =>
          Math.hypot(Math.abs(p.x) - w / 2, Math.abs(p.z) - h / 2) <
          p.radius * 0.03,
      )
    )
  )
    return;
  const face: ILauncherOutline = {
    frame: { origin: center.toArray(), forward, up: up.toArray(), scale: 1 },
    width: 2 * w,
    height: 2 * h,
    outline: [
      [-w, -h],
      [w, -h],
      [w, h],
      [-w, h],
    ],
    wells,
  };
  if (isPodProfile(face)) return face;
}

export function victorRack(
  a: IRemoval,
  b: IRemoval,
  high: IStripResult,
  low: IStripResult,
): { reach: number; face: ILauncherOutline } | undefined {
  const full = a.cappedRack,
    coarse = b.cappedRack;
  if (
    !full ||
    !coarse ||
    full.ledge ||
    coarse.ledge ||
    full.holes.length !== 4 ||
    coarse.holes.length !== 4 ||
    distance(full.forward, coarse.forward) > 0.001 ||
    full.holes.some((h) => h.rim.length < 8)
  )
    return;
  const face = grid(full);
  if (!face?.wells) return;
  const local = invertFrame(face.frame);
  const depth = Math.min(...full.holes.map((h) => h.depth));
  const claimed = new Set<number>();
  for (const { mouth, rim, radius, depth: d } of coarse.holes) {
    if (Math.abs(d - depth) > 0.02 * depth) return;
    const loop = rim.map((p) => {
      const [x, , z] = applyFrame(local, p);
      return [x, z] as const;
    });
    const match = face.wells.flatMap(({ x, z, radius: r }, i) =>
      distance(mouth, applyFrame(face.frame, [x, 0, z])) < 0.25 * r &&
      Math.abs(radius - r) < 0.25 * r &&
      rimClearance(loop, x, z) > 0.4 * r
        ? [i]
        : [],
    );
    if (match.length !== 1 || claimed.has(match[0])) return;
    claimed.add(match[0]);
  }
  const peaks = [high, low].map(
    (s) => lipHeight(face, s.surfaces, -depth)?.peak,
  );
  if (!peaks.every((p): p is number => p !== undefined && Number.isFinite(p)))
    return;
  // The actual highest surviving edge across the two meshes, with just
  // enough clearance for Float32 rounding at a flush face.
  const reach = Math.max(...peaks) + 0.00002;
  if (!(reach > 0 && reach < launcherLiftLimit(depth, face.wells))) return;
  const frame = {
    ...face.frame,
    origin: applyFrame(face.frame, [0, reach, 0]),
  };
  return { reach, face: { ...face, frame } };
}
