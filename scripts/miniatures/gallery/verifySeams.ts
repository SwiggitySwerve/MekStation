/**
 * Compare cut seams on a single section or the final damaged mesh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';

import { signedDist } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  type ISectionCut,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  type IPlaneFrame,
  planeFrame,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  edgeKey,
  PointWeld,
} from '@/components/gameplay/miniatureHierarchy/pointWeld';

type Mesh = readonly IMiniatureSurface[];

type Boundary = IPlaneFrame | { axis: number; coordinate: number };
const tolerances = new WeakMap<Mesh, number>();

function seamTolerance(body: Mesh) {
  const cached = tolerances.get(body);
  if (cached !== undefined) return cached;
  let extent = 1;
  for (const s of body)
    for (const n of s.positions) extent = Math.max(extent, Math.abs(n));
  const tolerance = 1e-5 * extent;
  tolerances.set(body, tolerance);
  return tolerance;
}

function boundaries(cuts: readonly ISectionCut[]) {
  const groups = new Map<MechPartGroup, Boundary[]>();
  for (const cut of cuts) {
    if (cut.mode !== SectionCutMode.CLIP_AND_CAP) continue;
    const planes = groups.get(cut.group) ?? [];
    groups.set(cut.group, planes);
    const add = (axis: number, coordinate: number) => {
      if (
        !planes.some(
          (p) => 'axis' in p && p.axis === axis && p.coordinate === coordinate,
        )
      )
        planes.push({ axis, coordinate });
    };
    const { point, normal } = cut.plane;
    const axis = normal.findIndex((n) => n !== 0);
    if (axis >= 0 && normal.every((n, k) => k === axis || n === 0))
      add(axis, point[axis]);
    else planes.push(planeFrame(point, normal));
    if (cut.clipBounds && cut.bounds)
      for (let k = 0; k < 3; k++) {
        add(k, cut.bounds.lo[k]);
        add(k, cut.bounds.hi[k]);
      }
  }
  return groups;
}

/** Scan each surface once for all the selected planes of its motion
 * group. At a corner only one common plane is needed, even if two match. */
function seam(
  mesh: Mesh,
  group: MechPartGroup,
  planes: readonly Boundary[],
  tolerance: number,
  /** Shared by both meshes of one comparison, so their edge keys match. */
  weld: PointWeld,
) {
  const abs = Math.abs;
  const open = new Map<number, number>();
  const words = Math.ceil(planes.length / 32);
  for (const { positions: p, indices, group: owner } of mesh) {
    if (owner !== group) continue;
    const masks = new Uint32Array((words * p.length) / 3);
    const keys = new Int32Array(p.length / 3);
    let seams = 0;
    for (let i = 0; i < p.length; i += 3) {
      const vertex = i / 3;
      let hit = false;
      for (let j = 0; j < planes.length; j++) {
        const b = planes[j];
        const d =
          'axis' in b
            ? p[i + b.axis] - b.coordinate
            : signedDist(p[i], p[i + 1], p[i + 2], b);
        if (abs(d) > tolerance) continue;
        masks[vertex * words + (j >>> 5)] |= 1 << (j & 31);
        hit = true;
      }
      if (hit) {
        keys[vertex] = weld.add(p[i], p[i + 1], p[i + 2]);
        seams++;
      }
    }
    if (!seams) continue;
    const edge = (from: number, to: number) => {
      for (let j = 0; j < words; j++) {
        if (!(masks[from * words + j] & masks[to * words + j])) continue;
        const a = keys[from],
          b = keys[to];
        if (a === b) return;
        const key = a < b ? edgeKey(a, b) : edgeKey(b, a);
        // Two co-oriented layers cannot close each other's opening.
        const balance = (open.get(key) ?? 0) + (a < b ? 1 : -1);
        if (balance) open.set(key, balance);
        else open.delete(key);
        return;
      }
    };
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2];
      if (words === 1 && !masks[a] && !masks[b]) continue;
      edge(a, b);
      edge(b, c);
      edge(c, a);
    }
  }
  return open;
}

/** A pre-existing defect excuses only the same direction and up to its
 * original multiplicity. Report unique defective geometric edges. */
export function countOpenSeams(
  body: Mesh,
  after: Mesh,
  cuts: readonly ISectionCut[],
): number {
  const tolerance = seamTolerance(body);
  let count = 0;
  for (const [group, planes] of boundaries(cuts)) {
    const weld = new PointWeld(1024);
    const open = seam(after, group, planes, tolerance, weld);
    if (!open.size) continue;
    const original = seam(body, group, planes, tolerance, weld);
    for (const [key, balance] of open) {
      const prior = original.get(key) ?? 0;
      if (balance > 0 ? prior < balance : prior > balance) count++;
    }
  }
  return count;
}
