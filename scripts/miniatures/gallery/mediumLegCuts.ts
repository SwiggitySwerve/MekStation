/**
 * A flat cut across either half of the Dervish print leaves most of the
 * thigh plate in place, and the center of its pelvis hangs below the cut.
 * Keep the small hip crowns that meet the upper group at the waist.
 * The Clint fits its own thigh cuts from the same measured hip box.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import {
  bipedLegs,
  hipCrowns,
  type IBipedLegs,
  solePelvis,
} from './bipedLegCuts';
import { matchesWaistRims } from './moveShells';
import { stripMesh, type IStripMesh } from './stripMesh';
import { replaceThighRoots } from './thighRoots';

// The broad face under the pelvis can have no vertices near its center.
// Intersect its actual edges, including those on the simplified mesh.
function sectionAtX({ positions: p, indices }: IStripMesh, x: number) {
  let bottom = Infinity,
    top = -Infinity;
  for (let i = 0; i < indices.length; i++) {
    const a = 3 * indices[i],
      b = 3 * indices[i % 3 === 2 ? i - 2 : i + 1];
    if (p[a] === p[b] || (p[a] - x) * (p[b] - x) > 0) continue;
    const t = (x - p[a]) / (p[b] - p[a]);
    const z = p[a + 2] + t * (p[b + 2] - p[a + 2]);
    bottom = Math.min(bottom, z);
    top = Math.max(top, z);
  }
  return { bottom, top };
}

/** Half the width of the hip box, and its underside at the center, for
 * legs whose root boxes both reach the floor. */
export function jointGap(
  mesh: IStripMesh,
  { floor, waist, center, legs }: IBipedLegs,
): { readonly bottom: number; readonly halfWidth: number } | undefined {
  if (legs.some((l) => l.bounds.lo[2] !== floor)) return;
  const knee = Math.max(...legs.map((l) => l.knee.plane.point[2]));
  const { bottom } = sectionAtX(mesh, center);
  if (!(knee < bottom && bottom < waist)) return;
  // Keep the inside edge of the nearest foot or shin outside the whole
  // box. Measure the pelvic plate across its lowest eighth, below the axle.
  const p = mesh.positions;
  let inside = Infinity,
    plate = 0;
  for (let i = 0; i < p.length; i += 3)
    if (p[i + 2] < knee) inside = Math.min(inside, Math.abs(p[i] - center));
  for (let i = 0; i < p.length; i += 3) {
    const distance = Math.abs(p[i] - center);
    if (distance < inside && p[i + 2] <= bottom + (waist - bottom) / 8)
      plate = Math.max(plate, distance);
  }
  if (plate && Number.isFinite(inside))
    return { bottom, halfWidth: (plate + inside) / 2 };
}

export function mediumLegCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'dervish-dv-6m') return cuts;
  const found = bipedLegs(surfaces, cuts);
  if (!found) return cuts;
  const { waist, center, legs } = found;
  const mesh = stripMesh(surfaces, G.Lower);
  const gap = jointGap(mesh, found);
  if (!gap) return cuts;
  const fits = [];
  for (const [side, { root }] of legs.entries()) {
    const wall = center + (side ? gap.halfWidth : -gap.halfWidth);
    const { bottom, top } = sectionAtX(mesh, wall);
    if (!(gap.bottom < bottom && bottom < top && top < waist)) return cuts;
    // The flat shoulder of the circular hip connector.
    const height = bottom + (top - bottom) * 0.77;
    if (height <= root.plane.point[2]) return cuts;
    const plane: ISectionCut['plane'] = {
      point: [0, 0, height],
      normal: [0, 0, -1],
    };
    fits.push({ wall, plane });
  }
  const changes = replaceThighRoots(surfaces, found, fits);
  if (!changes) return cuts;
  // The two cuts must leave one continuous bridge. A closed seam alone
  // can hide a loose rear bracket or part of a shoe beside the pelvis.
  const selected = [...changes.values()];
  const bridge = solePelvis(surfaces, selected);
  if (!bridge) return cuts;
  const upper = stripMesh(surfaces, G.Upper);
  for (const [side, { wall }] of fits.entries()) {
    const crowns = hipCrowns(upper, side === 1, wall, waist);
    if (
      crowns.length !== 1 ||
      !matchesWaistRims(upper, new Set([crowns[0].id]), bridge, waist)
    )
      return cuts;
  }
  return cuts.map((c) => changes.get(c) ?? c);
}
