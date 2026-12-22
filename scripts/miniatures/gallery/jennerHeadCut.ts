/**
 * The JR7-F head cut first takes the whole top of the torso above its
 * plane, including the dorsal block that carries the JR7-C, D, K and N
 * launcher rack. A cut that starts at the front edge of that block's flat
 * top leaves a square tray with a tall back wall. Start the cut where
 * everything standing above the hood ends (the block, its stepped grille
 * and the wings beside it), at hood height, and slope it down to the
 * original floor at the nose. A head loss then shears the forward hood,
 * its dome and the visor off and keeps the block whole.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { createSectionGeometryCheck } from './verifySections';

// A plateau face points straight up, within about 18 degrees.
const UPWARD = 0.95;

/** Upward faces inside the head box above its floor, and the box's top. */
function upwardFaces(surfaces: readonly IMiniatureSurface[], cut: ISectionCut) {
  const { lo, hi } = cut.bounds!;
  const floor = cut.plane.point[2];
  const faces: number[][] = [];
  let top = -Infinity;
  for (const { group, positions: p, indices } of surfaces) {
    if (group !== G.Upper) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const v = [0, 1, 2].flatMap((k) => {
        const j = 3 * indices[i + k];
        return [p[j], p[j + 1], p[j + 2]];
      });
      const inside = [0, 3, 6].every(
        (k) =>
          v[k] > lo[0] &&
          v[k] < hi[0] &&
          v[k + 1] > lo[1] &&
          v[k + 1] < hi[1] &&
          v[k + 2] > floor &&
          v[k + 2] <= hi[2],
      );
      if (!inside) continue;
      const ux = v[3] - v[0],
        uy = v[4] - v[1],
        uz = v[5] - v[2];
      const wx = v[6] - v[0],
        wy = v[7] - v[1],
        wz = v[8] - v[2];
      const nx = uy * wz - uz * wy,
        ny = uz * wx - ux * wz,
        nz = ux * wy - uy * wx;
      const length = Math.hypot(nx, ny, nz);
      if (!length) continue;
      top = Math.max(top, v[2], v[5], v[8]);
      if (nz / length > UPWARD) faces.push(v);
    }
  }
  return { faces, top };
}

/** The forward edge of the flat top inside the head box: upward faces at
 * the highest level of the box, within one-eighth of a model unit. */
function plateauFront(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  unit: number,
): number | undefined {
  const { faces, top } = upwardFaces(surfaces, cut);
  let front: number | undefined;
  for (const v of faces)
    if (Math.min(v[2], v[5], v[8]) > top - unit / 8)
      front = Math.max(front ?? -Infinity, v[1], v[4], v[7]);
  return front;
}

/** The hood top: the highest level of upward faces ahead of the block
 * that runs at least four units fore and aft. The grille's ledges are
 * narrower. Levels are binned at a fifth of a unit. */
function hoodTop(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  front: number,
  unit: number,
): number | undefined {
  const levels = new Map<number, { lo: number; hi: number; z: number }>();
  for (const v of upwardFaces(surfaces, cut).faces) {
    const ys = [v[1], v[4], v[7]];
    if (Math.min(...ys) <= front) continue;
    const key = Math.round((v[2] + v[5] + v[8]) / 3 / (unit / 5));
    const level = levels.get(key) ?? {
      lo: Infinity,
      hi: -Infinity,
      z: -Infinity,
    };
    level.lo = Math.min(level.lo, ...ys);
    level.hi = Math.max(level.hi, ...ys);
    level.z = Math.max(level.z, v[2], v[5], v[8]);
    levels.set(key, level);
  }
  let top: number | undefined;
  for (const { lo, hi, z } of levels.values())
    if (hi - lo >= 4 * unit) top = Math.max(top ?? -Infinity, z);
  return top;
}

/** The forward end of the block, its grille, the wings beside it and
 * their chamfers: upper geometry in the box standing above the hood top. */
function blockFront(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  front: number,
  hood: number,
  unit: number,
): number {
  const { hi } = cut.bounds!;
  let end = front;
  for (const { group, positions: p } of surfaces)
    if (group === G.Upper)
      for (let i = 0; i < p.length; i += 3)
        if (
          Math.abs(p[i]) < hi[0] &&
          p[i + 1] > end &&
          p[i + 1] < hi[1] &&
          p[i + 2] > hood + unit / 4
        )
          end = p[i + 1];
  return end;
}

export function jennerHeadCut(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'jenner-jr7-f') return cuts;
  const heads = cuts.filter((c) => c.section === S.HEAD);
  const [head] = heads;
  const normal = head?.plane.normal;
  if (
    heads.length !== 1 ||
    head.group !== G.Upper ||
    head.mode !== SectionCutMode.CLIP_AND_CAP ||
    !head.clipBounds ||
    !head.bounds ||
    normal[0] !== 0 ||
    normal[1] !== 0 ||
    normal[2] !== 1
  )
    return cuts;
  let height = 0;
  for (const { group, positions: p } of surfaces)
    if (group === G.Upper)
      for (let i = 2; i < p.length; i += 3) height = Math.max(height, p[i]);
  const unit = height / 100;
  const front = plateauFront(surfaces, head, unit);
  const { lo, hi } = head.bounds;
  // The cockpit must stay inside the box, ahead of the retained block.
  if (front === undefined || front <= lo[1] || front >= hi[1]) return cuts;
  const floor = head.plane.point[2];
  const z = hoodTop(surfaces, head, front, unit);
  if (z === undefined || z <= floor || z >= hi[2]) return cuts;
  // Clear the last front face, so the box wall never lies on one.
  const y = blockFront(surfaces, head, front, z, unit) + unit / 20;
  if (y >= hi[1]) return cuts;
  // From the block's front at hood height down to the floor at the nose.
  const run = hi[1] - y,
    drop = z - floor,
    length = Math.hypot(run, drop);
  const cut: ISectionCut = {
    ...head,
    plane: { point: [0, y, z], normal: [0, drop / length, run / length] },
    bounds: { lo: [lo[0], y, lo[2]], hi },
  };
  if (createSectionGeometryCheck(surfaces)(cut).length) return cuts;
  return cuts.map((c) => (c === head ? cut : c));
}
