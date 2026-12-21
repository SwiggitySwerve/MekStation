/**
 * A clear front rim can still have armor between it and the recessed end
 * of a tube. Limit just that cavity, in the actual detail mesh and grid.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IPodRamp } from '@/components/gameplay/miniatureHierarchy/podProfile';

import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  launcherRegion,
  podCellGeometry,
} from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import {
  CELL_END_DEPTH,
  CELL_RETURN_DEPTH,
  cellBoreRadius,
  cellCavity,
  cellSideCount,
} from '@/components/gameplay/miniatureAssets/weapons/racks';
import {
  MODULE_STYLES,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons/styles';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  podBounds,
  podOffset,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

import { clipToHalfPlane as clip } from './launcherClearance';

const styles = MODULE_STYLES.filter(isLauncherStyle);

interface IFace {
  readonly corners: Vector3[];
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly peak: number;
}

/** Ignore the rest of the body before testing each interchangeable grid. */
function behindPlate(seat: ISeatHardpoint, body: readonly IMiniatureSurface[]) {
  const pod = seat.podFace!;
  const { outline, bayHeight, ramp } = pod.profile!;
  const { left, right, top, bottom, height } = podBounds(outline);
  const extra = ((bayHeight ?? height) - height) / 2;
  const back = pod.front + podOffset(ramp, top) - seat.emptyCover!.depth;
  const nearby: IFace[] = [];
  for (const { positions: p, indices } of transformByFrame(
    body,
    invertFrame(seat.anchor.rest),
  )) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3;
      const peak = Math.max(p[a + 1], p[b + 1], p[c + 1]);
      if (peak < back) continue;
      const x0 = Math.min(p[a], p[b], p[c]),
        x1 = Math.max(p[a], p[b], p[c]);
      if (x0 > right || x1 < left) continue;
      const z0 = Math.min(p[a + 2], p[b + 2], p[c + 2]),
        z1 = Math.max(p[a + 2], p[b + 2], p[c + 2]);
      if (z0 > top + extra || z1 < bottom - extra) continue;
      nearby.push({
        corners: [a, b, c].map((j) => new Vector3().fromArray(p, j)),
        left: x0,
        right: x1,
        top: z1,
        bottom: z0,
        peak,
      });
    }
  }
  return nearby;
}

function cavity(close: boolean) {
  const n = cellSideCount(close);
  const directions = Array.from({ length: n }, (_, i) => {
    const a = (i * 2 * Math.PI) / n;
    return [Math.cos(a), Math.sin(a)] as const;
  });
  return { directions, stations: cellCavity(close) };
}

interface IOpening {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly front: number;
  readonly step: number;
  readonly ramp?: IPodRamp;
}

/** In each polygon sector the tapered wall and the carrier triangle
 * are planar. The limiting ratio of axial room to requested depth occurs
 * at a vertex of their clipped overlap, including an edge between samples. */
function limitDepth(
  { x, z, radius: r, front, step, ramp }: IOpening,
  nearby: readonly IFace[],
  { directions, stations }: ReturnType<typeof cavity>,
  clearance: number,
) {
  const nominal = step * CELL_RETURN_DEPTH;
  let limit = nominal;
  const bottom = podOffset(ramp, z - r),
    top = podOffset(ramp, z + r);
  // Across a fold the chords joining the emitted rim vertices lie above
  // this secant. It is exact on a single flat or sloping panel.
  const room = (p: Vector3) =>
    front + bottom + ((top - bottom) * (p.z - z + r)) / (2 * r) - p.y;
  const deepest = front + top - step * stations[stations.length - 1].depth;
  for (const f of nearby) {
    if (
      f.peak < deepest ||
      f.left > x + r ||
      f.right < x - r ||
      f.top < z - r ||
      f.bottom > z + r
    )
      continue;
    for (const [j, [ax, az]] of directions.entries()) {
      const [bx, bz] = directions[(j + 1) % directions.length];
      let part = clip(f.corners, (p) => ax * (p.z - z) - az * (p.x - x));
      if (!part.length) continue;
      part = clip(part, (p) => bz * (p.x - x) - bx * (p.z - z));
      if (!part.length) continue;
      const scale = r * (ax * bz - az * bx);
      const radial = (p: Vector3) =>
        ((bz - az) * (p.x - x) + (ax - bx) * (p.z - z)) / scale;
      part = clip(part, (p) => 1 - radial(p));
      for (let k = 1; k < stations.length && part.length; k++) {
        const a = stations[k - 1],
          b = stations[k];
        const outside = clip(part, (p) => radial(p) - b.radius);
        for (const p of outside) {
          const t = (a.radius - radial(p)) / (a.radius - b.radius);
          const depth = a.depth + t * (b.depth - a.depth);
          const gap = room(p);
          if (gap <= clearance) return null;
          if (depth > 0 && gap < step * depth)
            limit = Math.min(
              limit,
              ((gap - clearance) * CELL_RETURN_DEPTH) / depth,
            );
        }
        part = clip(part, (p) => b.radius - radial(p));
      }
      for (const p of part) {
        const gap = room(p);
        if (gap <= clearance) return null;
        if (gap < step * CELL_END_DEPTH)
          limit = Math.min(
            limit,
            ((gap - clearance) * CELL_RETURN_DEPTH) / CELL_END_DEPTH,
          );
      }
    }
  }
  return limit < nominal ? limit : null;
}

/** A style can change the cell positions even at the same opening count.
 * Resolve the actual layout once during preparation and group identical
 * limits. Empty covers, the outer steel and all seat frames stay put. */
export function fitBoreLimits(
  seat: ISeatHardpoint,
  body: readonly IMiniatureSurface[],
  level: MountLevel,
): ISeatHardpoint {
  const pod = seat.podFace,
    profile = pod?.profile;
  if (
    !pod ||
    !profile?.wells ||
    !seat.emptyCover ||
    profile.centerSeam ||
    profile.boreSlope ||
    profile.maxSleeveDepth ||
    profile.boreLimits
  )
    return seat;
  const nearby = behindPlate(seat, body);
  if (!nearby.length) return seat;
  const region = launcherRegion(seat.location);
  const shape = cavity(level === MountLevel.Studio);
  const clearance = 2e-5 / seat.anchor.rest.scale;
  const groups = new Map<
    string,
    { styles: ModuleStyle[]; depths: (number | null)[] }
  >();
  const checked = new Map<string, number | null>();
  for (const style of styles) {
    const geometry = podCellGeometry(pod, seat.emptyCover.depth, style, region);
    if (!geometry) continue;
    const { diameter, depthScale, grid, plate, measured } = geometry;
    const step = diameter * depthScale;
    const depths = grid.map(({ x, z, extension = 0 }, i) => {
      const radius = cellBoreRadius(diameter, measured?.[i].radius);
      const front = pod.front + extension * depthScale;
      const key = [x, z, radius, front, step].join('/');
      const prior = checked.get(key);
      if (prior !== undefined) return prior;
      const depth = limitDepth(
        { x, z, radius, front, step, ramp: plate.ramp },
        nearby,
        shape,
        clearance,
      );
      checked.set(key, depth);
      return depth;
    });
    if (depths.every((v) => v === null)) continue;
    const key = JSON.stringify(depths);
    const previous = groups.get(key);
    if (previous) previous.styles.push(style);
    else groups.set(key, { styles: [style], depths });
  }
  if (!groups.size) return seat;
  const fitted = { ...profile, boreLimits: Array.from(groups.values()) };
  return { ...seat, podFace: { ...pod, profile: fitted } };
}
