/**
 * A conservative all-yaw check for hand-held equipment. This is independent
 * of the six standing game poses checked by clearsLegs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

type Body = readonly IMiniatureSurface[];

function clip(
  points: readonly Vector3[],
  z: number,
  above: boolean,
): Vector3[] {
  const kept: Vector3[] = [];
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length];
    const inside = above ? a.z >= z : a.z <= z;
    if (inside) kept.push(a);
    if (inside !== (above ? b.z >= z : b.z <= z))
      kept.push(new Vector3().lerpVectors(a, b, (z - a.z) / (b.z - a.z)));
  }
  return kept;
}

/** The nearest point in a projected convex polygon is on an edge unless
 * the polygon surrounds the yaw axis. In that case its radius is zero. */
function innerRadius(points: readonly Vector3[]): number {
  let radius = Infinity,
    positive = false,
    negative = false;
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length];
    const cross = a.x * b.y - a.y * b.x;
    if (cross > 0) positive = true;
    if (cross < 0) negative = true;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length
      ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / length))
      : 0;
    radius = Math.min(radius, Math.hypot(a.x + t * dx, a.y + t * dy));
  }
  // A degenerate projection (all crosses zero) lies on a radial line.
  // Its edges still span the complete segment, including any axis contact.
  return positive === negative ? radius : 0;
}

/** Clip every triangle, including long faces with no vertex in a shared
 * band. The leg's maximum projected radius is always at a clipped corner. */
function radialProfile(
  surfaces: Body,
  inner: boolean,
  bands: number,
  [lo, hi]: readonly [number, number],
) {
  const profile = new Map<number, number>();
  for (const { positions, indices } of surfaces) {
    if (indices.length % 3) return;
    for (let i = 0; i < indices.length; i += 3) {
      const triangle = [0, 1, 2].map((k) =>
        new Vector3().fromArray(positions, 3 * indices[i + k]),
      );
      if (triangle.some((p) => !Number.isFinite(p.x + p.y + p.z))) return;
      const heights = triangle.map((p) => Math.floor(p.z * bands));
      const first = Math.min(...heights),
        last = Math.max(...heights);
      for (let j = Math.max(lo, first); j <= Math.min(hi, last); j++) {
        const polygon =
          first === last
            ? triangle
            : clip(clip(triangle, j / bands, true), (j + 1) / bands, false);
        if (!polygon.length) continue;
        if (inner)
          profile.set(
            j,
            Math.min(profile.get(j) ?? Infinity, innerRadius(polygon)),
          );
        else
          profile.set(
            j,
            Math.max(
              profile.get(j) ?? 0,
              ...polygon.map((p) => Math.hypot(p.x, p.y)),
            ),
          );
      }
    }
  }
  return profile;
}

/** Positive proves separation at every yaw about the model's Z axis.
 * Zero or negative is inconclusive: parts may occupy different heights
 * in a band. It does not establish an actual collision or reject a pose. */
export function continuousToolClearance(body: Body, tool: Body): number {
  const legs = body.filter((s) => s.group === G.Lower);
  if (tool.some((s) => s.group !== G.Upper)) return 0;
  const a = groupBounds(legs, G.Lower),
    b = groupBounds(tool, G.Upper);
  if (!a.has || !b.has) return 0;
  // 0.05 model units per band on gallery prints. For exceptionally tall
  // inputs coarsen the bands, which can only make the proof stricter.
  const extent = Math.max(
    ...[...a.lo, ...a.hi, ...b.lo, ...b.hi].map(Math.abs),
  );
  if (!Number.isFinite(extent)) return 0;
  const bands = Math.min(20, 2048 / extent);
  // Validate every face, but only clip bands shared by the two meshes.
  const shared = [
    Math.floor(Math.max(a.lo[2], b.lo[2]) * bands),
    Math.floor(Math.min(a.hi[2], b.hi[2]) * bands),
  ] as const;
  const lower = radialProfile(legs, false, bands, shared),
    upper = radialProfile(tool, true, bands, shared);
  if (!lower || !upper) return 0;
  let gap = Infinity;
  for (const [band, radius] of upper) {
    const leg = lower.get(band);
    if (leg !== undefined) gap = Math.min(gap, radius - leg);
  }
  if (gap === Infinity)
    return Math.max(0, b.lo[2] - a.hi[2], a.lo[2] - b.hi[2]);
  return Math.abs(gap) <= extent * 1e-10 ? 0 : gap;
}
