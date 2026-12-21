/**
 * A flat cut across either half of these prints leaves most of the thigh
 * plate in place. The center of the Dervish pelvis also hangs below it.
 * Keep the small hip crowns that meet the upper group at the waist.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  type ISectionCut,
  SectionCutMode as Mode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { legChainsForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { nestedLeg } from './cutsLegSeams';
import { matchesWaistRims } from './moveShells';
import { stripMesh, type IStripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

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

function jointGap(
  mesh: IStripMesh,
  center: number,
  knee: number,
  waist: number,
) {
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
  const clint = modelId === 'clint-clnt-2-3t';
  if (!clint && modelId !== 'dervish-dv-6m') return cuts;
  const lower = groupBounds(surfaces, G.Lower);
  if (!lower.has || !surfaces.some((s) => s.group === G.Upper)) return cuts;
  const waist = lower.hi[2];
  const legs = [];
  for (const { thigh, shin, foot } of legChainsForConfiguration(C.BIPED)) {
    const chain = [thigh, shin, foot].map((id) =>
      cuts.filter((c) => c.section === id),
    );
    if (chain.some((row) => row.length !== 1)) return cuts;
    const [root, knee, ankle] = chain.map((row) => row[0]);
    if (
      [root, knee, ankle].some(
        (c) =>
          c.group !== G.Lower ||
          c.mode !== Mode.CLIP_AND_CAP ||
          !c.clipBounds ||
          !c.bounds ||
          c.plane.normal[2] !== -1,
      ) ||
      !root.bounds ||
      root.bounds.lo[2] !== lower.lo[2] ||
      root.bounds.hi[2] !== waist ||
      ankle.plane.point[2] >= knee.plane.point[2] ||
      knee.plane.point[2] >= root.plane.point[2]
    )
      return cuts;
    legs.push({ root, bounds: root.bounds, knee, ankle });
  }
  const center = legs[0].bounds.hi[0];
  if (center !== legs[1].bounds.lo[0]) return cuts;
  const mesh = stripMesh(surfaces, G.Lower);
  const gap = jointGap(
    mesh,
    center,
    Math.max(...legs.map((l) => l.knee.plane.point[2])),
    waist,
  );
  if (!gap) return cuts;
  const changes = new Map<ISectionCut, ISectionCut>();
  const check = createSectionGeometryCheck(surfaces);
  for (const [
    side,
    {
      root,
      bounds: { lo, hi },
      knee,
      ankle,
    },
  ] of legs.entries()) {
    const x = center + (side ? gap.halfWidth : -gap.halfWidth);
    const { bottom, top } = sectionAtX(mesh, x);
    if (!(gap.bottom < bottom && bottom < top && top < waist)) return cuts;
    // The Clint has a rear strut joined below the axle. A 3:4 incline
    // clears the strut but keeps the forward edge of the crown anchored.
    // The Dervish uses the flat shoulder of its circular hip connector.
    const height = bottom + (top - bottom) * (clint ? 0.95 : 0.77);
    if (height <= root.plane.point[2]) return cuts;
    const next: ISectionCut = {
      ...root,
      plane: {
        point: [0, 0, height],
        normal: clint ? [0, -0.6, -0.8] : [0, 0, -1],
      },
      bounds: side
        ? { lo: [x, lo[1], lo[2]], hi }
        : { lo, hi: [x, hi[1], hi[2]] },
    };
    if (check(next).length || !nestedLeg(surfaces, next, [knee, ankle]))
      return cuts;
    changes.set(root, next);
  }
  // The two cuts must leave one continuous bridge. A closed seam alone
  // can hide a loose rear bracket or part of a shoe beside the pelvis.
  const selected = [...changes.values()];
  const result = segmentBodySurfaces(
    surfaces,
    selected.map((c) => c.section),
    selected,
  );
  const bridge = stripMesh(result.surfaces, G.Lower);
  if (
    bridge.shells.length !== 1 ||
    countOpenSeams(surfaces, result.surfaces, selected)
  )
    return cuts;
  const upper = stripMesh(surfaces, G.Upper);
  for (const side of [-1, 1]) {
    const crowns = upper.shells.filter(
      (s) =>
        s.lo[2] === waist &&
        (side < 0
          ? s.hi[0] < center - gap.halfWidth
          : s.lo[0] > center + gap.halfWidth),
    );
    if (
      crowns.length !== 1 ||
      !matchesWaistRims(upper, new Set([crowns[0].id]), bridge, waist)
    )
      return cuts;
  }
  return cuts.map((c) => changes.get(c) ?? c);
}
