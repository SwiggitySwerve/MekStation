/**
 * A retaining flange can hide the edge of a mouth even if its centerline
 * is clear. Measure in the shared artist frame before fitting either seat.
 */
import { Line3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IPodWell } from '@/components/gameplay/miniatureHierarchy/podProfile';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  capLoops2D,
  pointInLoop,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  isPodProfile,
  podBounds,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { ILauncherOutline } from './launcherOutline';
import type { IRemoval } from './types';

import { insetExposedPlate } from './exposedLip';

export interface IPair {
  readonly studio: IRemoval;
  readonly board: IRemoval;
}

// Float32 mesh coordinates can round on either side of an exactly flush lip.
const EPS = 1e-5;

export function clipToHalfPlane(
  polygon: Vector3[],
  side: (p: Vector3) => number,
): Vector3[] {
  const result: Vector3[] = [];
  for (const [i, a] of polygon.entries()) {
    const b = polygon[(i + 1) % polygon.length];
    const u = side(a),
      v = side(b);
    if (u >= 0) result.push(a);
    if (u >= 0 !== v >= 0) result.push(a.clone().lerp(b, u / (u - v)));
  }
  return result;
}

/** Check both a face over the center and an edge across the opening,
 * including a wall projected edge-on. */
function occludes(polygon: Vector3[], wells: readonly IPodWell[]) {
  const uv = polygon.map(({ x, z }) => new Vector3(x, 0, z));
  const loop = uv.map((_, i) => i);
  const point = new Vector3(),
    nearest = new Vector3(),
    edge = new Line3();
  return wells.some(({ x, z, radius, extension }) => {
    if (extension) return false;
    if (pointInLoop([x, z], loop, (i) => [uv[i].x, uv[i].z])) return true;
    point.set(x, 0, z);
    return uv.some((p, i) => {
      edge.set(p, uv[(i + 1) % uv.length]);
      const closest = edge.distanceSq()
        ? edge.closestPointToPoint(point, true, nearest)
        : p;
      return closest.distanceToSquared(point) <= (radius + EPS) ** 2;
    });
  });
}

export function lipHeight(
  face: ILauncherOutline,
  meshes: readonly IMiniatureSurface[],
  floor = 0,
  edge?: Vector3[],
): { peak: number; blocked: boolean } | undefined {
  const { outline, frame, wells } = face;
  if (!wells?.length) return;
  const { left, right, top, bottom } = podBounds(outline);
  const panels = capLoops2D([outline.map((_, i) => i)], (i) => outline[i]);
  let peak = -Infinity,
    blocked = false;
  for (const { positions: p, indices, material } of transformByFrame(
    meshes,
    invertFrame(frame),
  )) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = 3 * indices[i],
        b = 3 * indices[i + 1],
        c = 3 * indices[i + 2];
      if (
        Math.max(p[a + 1], p[b + 1], p[c + 1]) < floor - EPS ||
        Math.max(p[a], p[b], p[c]) < left ||
        Math.min(p[a], p[b], p[c]) > right ||
        Math.max(p[a + 2], p[b + 2], p[c + 2]) < bottom ||
        Math.min(p[a + 2], p[b + 2], p[c + 2]) > top
      )
        continue;
      const exposed = clipToHalfPlane(
        [a, b, c].map((j) => new Vector3().fromArray(p, j)),
        (v) => v.y - floor + EPS,
      );
      if (!blocked) blocked = occludes(exposed, wells);
      // The next weapon can use different cells inside the same lip.
      // Limit the measured height to the actual (possibly notched) plate.
      for (const ids of panels) {
        let part = exposed;
        for (let j = 0; j < 3 && part.length; j++) {
          const [x, z] = outline[ids[j]],
            [u, v] = outline[ids[(j + 1) % 3]];
          part = clipToHalfPlane(
            part,
            (p) => (u - x) * (p.z - z) - (v - z) * (p.x - x),
          );
        }
        if (!part.length) continue;
        if (material === M.Eye || material === M.Glint) return;
        edge?.push(...part);
        for (const p of part) peak = Math.max(peak, p.y);
      }
    }
  }
  return { peak, blocked };
}

export function launcherLiftLimit(
  reach: number,
  wells: readonly IPodWell[],
): number {
  return Math.min(reach, ...wells.map((w) => w.radius)) / 2;
}

/** The wells and reaches of a plain pod face that both detail levels share:
 * unscaled, with no lift, cap, stock piece, ramp, projection, seam, clearance
 * or slope. Undefined for any other pair. */
export function plainLauncherPair({ studio: a, board: b }: IPair) {
  const face = a.face;
  if (
    !face?.wells?.length ||
    face !== b.face ||
    face.frame.scale !== 1 ||
    face.projected ||
    face.ramp ||
    face.centerSeam ||
    face.shieldClearance ||
    face.maxSleeveDepth ||
    face.boreSlope !== undefined ||
    a.roofRowLift !== undefined ||
    b.roofRowLift !== undefined ||
    a.cappedRack ||
    b.cappedRack ||
    a.stockPiece ||
    b.stockPiece ||
    !a.reach ||
    !b.reach ||
    a.openings !== face.wells.length ||
    a.openings !== b.openings ||
    a.location !== b.location ||
    a.rear !== b.rear ||
    !isPodProfile(face)
  )
    return;
  return { face, wells: face.wells, studioReach: a.reach, boardReach: b.reach };
}

/** Require a corroborated bank, an actual obstructed aperture and only a
 * shallow retaining lip. Keep the original backing, aim and tube pattern.
 * The raw per-mesh measurements stay in strip.removals for comparison. */
export function clearLauncherLip(
  pair: IPair,
  studio: readonly IMiniatureSurface[],
  board: readonly IMiniatureSurface[],
): IPair {
  const plain = plainLauncherPair(pair);
  if (!plain) return pair;
  const { face, wells, studioReach, boardReach } = plain;
  const { studio: a, board: b } = pair;
  const edge =
    wells.length === 6 && face.outline.length === 8
      ? ([] as Vector3[])
      : undefined;
  const high = lipHeight(face, studio, 0, edge),
    low = lipHeight(face, board, 0, edge);
  if (!high || !low) return pair;
  if (!high.blocked && !low.blocked) {
    if (!edge || a.kind !== b.kind) return pair;
    const fitted = insetExposedPlate(a, edge);
    if (!fitted) return pair;
    // The wall slopes inward behind these mouths. Clip the actual fitted
    // footprint all the way down to its support on both detail meshes.
    const back = lipHeight(fitted, studio, -studioReach);
    const coarse = lipHeight(fitted, board, -boardReach);
    if (!back || !coarse) return pair;
    const maxSleeveDepth = -Math.max(back.peak, coarse.peak) - 2 * EPS;
    if (
      !(
        maxSleeveDepth > EPS &&
        maxSleeveDepth < Math.min(studioReach, boardReach)
      )
    )
      return pair;
    const insert = { ...fitted, maxSleeveDepth };
    return { studio: { ...a, face: insert }, board: { ...b, face: insert } };
  }
  const peak = Math.max(high.peak, low.peak);
  if (!Number.isFinite(peak)) return pair;
  const launcherLift = Math.max(0, peak) + 2 * EPS;
  // A taller obstacle can be an adjacent pod or the housing itself.
  // Leave it for a geometry-specific repair instead of pushing through it.
  const limit = launcherLiftLimit(Math.min(studioReach, boardReach), wells);
  if (launcherLift > limit) return pair;
  const origin = applyFrame(face.frame, [0, launcherLift, 0]);
  const fitted = { ...face, frame: { ...face.frame, origin } };
  return {
    studio: { ...a, face: fitted, launcherLift },
    board: { ...b, face: fitted, launcherLift },
  };
}
