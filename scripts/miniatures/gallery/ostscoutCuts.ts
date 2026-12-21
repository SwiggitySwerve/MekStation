/**
 * A reaching arm makes the jumping Ostscout's overall width a poor guide
 * to its torso. Measure the gaps between the helmet and both mast grilles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { jumpContours } from './jumpCuts';
import { galleryEyes, stripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

/** Only the repaired jump pose has two raised legs on a welded base.
 * Resolve its wrist and elbow remnants before moving the torso walls. */
export function ostscoutCuts(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (
    body.some((s) => s.group !== G.Lower) ||
    ![S.LEFT_THIGH, S.RIGHT_THIGH].every((section) =>
      cuts.some(
        (c) => c.section === section && c.plane.normal[2] === 1 && c.clipBounds,
      ),
    )
  )
    return cuts;
  const mesh = stripMesh(body, G.Lower);
  if (mesh.shells.length !== 1) return cuts;
  const unit = mesh.shells[0].hi[2] / 100;
  const { eye } = galleryEyes(body, G.Lower);
  const z = 89.5 * unit;
  if (!eye.has || eye.hi[2] >= z) return cuts;
  // At the crown, the five separate contours are mast, grille, helmet,
  // grille and mast. Above them only the two antennae may continue.
  const layer = (height: number) =>
    jumpContours(mesh, height)
      .filter((b) => b.max.x - b.min.x > unit)
      .sort((a, b) => a.min.x - b.min.x);
  const crown = layer(z),
    tips = layer(93 * unit);
  if (crown.length !== 5 || tips.length !== 2) return cuts;
  const [left, innerLeft, head, innerRight, right] = crown;
  const front = Math.max(innerLeft.max.y, innerRight.max.y) + unit / 2;
  const center = (eye.lo[0] + eye.hi[0]) / 2;
  if (
    head.min.x >= center ||
    head.max.x <= center ||
    head.max.y <= front ||
    innerLeft.max.x >= head.min.x ||
    innerRight.min.x <= head.max.x ||
    [left, right].some(
      (mast, i) => !mast.intersectsBox(tips[i]) || mast.max.y >= front,
    )
  )
    return cuts;

  const walls = cuts.filter(
    (c) => c.section === S.LEFT_TORSO || c.section === S.RIGHT_TORSO,
  );
  if (walls.length !== 2 || walls[0].section === walls[1].section) return cuts;
  const adjusted = new Map<ISectionCut, ISectionCut>();
  const check = createSectionGeometryCheck(body);
  for (const wall of walls) {
    const sign = wall.section === S.LEFT_TORSO ? -1 : 1;
    if (
      wall.group !== G.Lower ||
      !wall.bounds ||
      !wall.clipBounds ||
      wall.plane.normal[0] !== sign
    )
      return cuts;
    const x =
      sign < 0
        ? (innerLeft.max.x + head.min.x) / 2
        : (head.max.x + innerRight.min.x) / 2;
    // The chest flares forward and widens below the sloping grille. A
    // vertical slice leaves the grille's inside corner or clips the visor.
    const d = Math.hypot(1, 0.21, 0.07);
    const cut: ISectionCut = {
      ...wall,
      plane: { point: [x, front, z], normal: [sign / d, -0.21 / d, 0.07 / d] },
    };
    if (check(cut).length) return cuts;
    adjusted.set(wall, cut);
  }
  const plan = cuts.map((c) => adjusted.get(c) ?? c);
  for (const wall of walls) {
    const gone = sectionSubtree(wall.section, C.BIPED);
    const selected = plan.filter((c) => gone.includes(c.section));
    const after = segmentBodySurfaces(body, gone, selected);
    // A closed two-triangle chip is still a detached part of the shoulder.
    if (
      countOpenSeams(body, after.surfaces, selected) ||
      stripMesh(after.surfaces, G.Lower).shells.length !== 1
    )
      return cuts;
  }
  return plan;
}
