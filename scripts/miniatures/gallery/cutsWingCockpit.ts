/**
 * A winged biped's projecting visor can share the chest casting that
 * supports both wings. Keep the casting and cut only its forward face.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type {
  ISectionCut,
  ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IFragmentRepair, touches } from './repairFragments';

import { openSeamOnly } from './cutsSeams';
import { galleryEyes, stripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { createSectionGeometryCheck } from './verifySections';

/** Only after the wing repair has verified both shoulders, the vanes
 * and the unchanged seam report on the original forward plane. */
export function fitWingCockpit(
  wing: IFragmentRepair,
  intersects: typeof touches,
): IFragmentRepair {
  const { surfaces, cuts } = wing;
  const head = cuts.find((c) => c.section === S.HEAD);
  const check = createSectionGeometryCheck(surfaces);
  if (!head?.bounds || !openSeamOnly(head, check)) return wing;
  const { eye, lowerEye } = galleryEyes(surfaces, G.Upper);
  const width = eye.hi[0] - eye.lo[0];
  if (!eye.has || lowerEye.has || width <= 0 || eye.hi[1] - eye.lo[1] < width)
    return wing;
  const mesh = stripMesh(surfaces, G.Upper);
  const painted = mesh.shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  const [chest] = painted;
  if (
    painted.length !== 1 ||
    span(chest, 0) < 3 * width ||
    chest.triangles.some((t) => mesh.materialByTriangle[t] === M.Weapon)
  )
    return wing;

  // Clip from the cheek first. Start with the close collar and then
  // allow the high, asymmetric hood on coarser faces. Measure both from
  // this mesh's own glass and leave the lower chest above the waist.
  const u = width / 8;
  for (const [left, right, roof] of [
    [0.5, 0.5, 0.5],
    [0.625, 2.5, 7],
  ]) {
    const bounds: ISectionCutBounds = {
      lo: [eye.lo[0] - left * u, eye.lo[1] - 1.25 * u, eye.lo[2] - 9 * u],
      hi: [eye.hi[0] + right * u, head.bounds.hi[1], eye.hi[2] + roof * u],
    };
    const { lo, hi } = bounds;
    if (
      lo[1] <= head.plane.point[1] ||
      lo[2] < head.bounds.lo[2] ||
      hi[2] > head.bounds.hi[2] ||
      !chest.lo.every((v, i) => v < lo[i]) ||
      chest.hi[0] <= hi[0] ||
      chest.hi[2] <= hi[2]
    )
      continue;
    const box = new Box3(new Vector3(...lo), new Vector3(...hi));
    if (
      mesh.shells.some((s) => s !== chest && intersects(box, mesh, s.triangles))
    )
      continue;
    const trial: ISectionCut = {
      ...head,
      plane: { point: lo, normal: [1, 0, 0] },
      bounds,
    };
    if (check(trial).length) continue;
    const loss = segmentBodySurfaces(surfaces, [S.HEAD], [trial]);
    const after = stripMesh(loss.surfaces, G.Upper);
    // A sealed seam can still weld two overlapping skins or detach the
    // hood. Keep one chest spanning the same shoulders, back and waist.
    if (
      !loss.capTriangles ||
      after.shells.length !== mesh.shells.length ||
      !after.shells.some(
        (s) =>
          s.lo.every((v, i) => v === chest.lo[i]) &&
          s.hi[0] === chest.hi[0] &&
          s.hi[2] === chest.hi[2],
      )
    )
      continue;
    return { ...wing, cuts: cuts.map((c) => (c === head ? trial : c)) };
  }
  return wing;
}
