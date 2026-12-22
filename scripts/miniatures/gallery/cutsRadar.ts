/**
 * A single transverse radar beam on a welded upper body can overhang both
 * torso walls and one arm. Bound the side cuts above the two shoulders.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { retryOpenCut } from './cutsSeams';
import { uprightSlices } from './shoulderContacts';
import { galleryBounds, stripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function centralRadar(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration: MechConfiguration,
  mesh: IStripMesh,
  eye: ISectionCutBounds,
  head: ISectionCut,
): readonly ISectionCut[] | undefined {
  const sides = [
    S.LEFT_TORSO,
    S.LEFT_UPPER_ARM,
    S.RIGHT_TORSO,
    S.RIGHT_UPPER_ARM,
  ];
  if (
    !head.bounds ||
    !head.clipBounds ||
    head.plane.normal[1] !== 1 ||
    paired.length !== 4 ||
    [L.LEFT_ARM, L.RIGHT_ARM].some((location) =>
      ['trim', 'wells'].some(
        (kind) =>
          !paired.some(
            (r) =>
              r.location === location &&
              !r.rear &&
              r.kind === kind &&
              !r.openings,
          ),
      ),
    )
  )
    return;
  const walls = cuts.filter((c) => sides.includes(c.section));
  const { upper, height } = galleryBounds(body);
  const { lo, hi } = upper;
  if (
    walls.length !== 4 ||
    walls.some(
      (w, i) =>
        w.section !== sides[i] ||
        w.group !== G.Upper ||
        w.mode !== Mode.CLIP_AND_CAP ||
        w.plane.normal[0] !== (i < 2 ? -1 : 1) ||
        (w.bounds &&
          (!w.clipBounds ||
            w.bounds.lo.some((v, j) => v > lo[j] || w.bounds!.hi[j] < hi[j]))),
    )
  )
    return;
  const width = eye.hi[0] - eye.lo[0],
    level = head.bounds.hi[2];
  if (
    width <= 0 ||
    hi[2] - level < 2 * width ||
    paired.some((p) => p.center[2] + p.height / 2 >= level)
  )
    return;
  const slice = uprightSlices(mesh);
  // Each outboard projection must terminate below a common overhang.
  // The middle projection must carry the radar and end at the roof.
  const parts = slice(level)
    .filter((p) => p.hi[1] - level > width / 4)
    .sort((a, b) => a.ring.lo[0] - b.ring.lo[0]);
  if (parts.length !== 3) return;
  const [left, middle, right] = parts;
  const shoulder = Math.max(left.hi[1], right.hi[1]);
  const ceiling = shoulder + width / 3;
  if (
    left.shell !== middle.shell ||
    right.shell !== middle.shell ||
    left.hi[0] >= middle.ring.lo[0] ||
    right.lo[0] <= middle.ring.hi[0] ||
    left.lo[0] >= walls[1].plane.point[0] ||
    right.hi[0] <= walls[3].plane.point[0] ||
    Math.abs(left.hi[1] - right.hi[1]) > width / 4 ||
    middle.hi[1] !== hi[2] ||
    hi[2] - ceiling < width
  )
    return;
  const top = slice(ceiling);
  if (top.length !== 1) return;
  const [beam] = top;
  if (
    beam.shell !== middle.shell ||
    beam.ring.lo[0] >= walls[0].plane.point[0] ||
    beam.ring.hi[0] <= walls[2].plane.point[0] ||
    beam.ring.hi[2] - beam.ring.lo[2] > 2 * width ||
    -beam.ring.lo[2] >= eye.lo[1] ||
    (beam.lo[0] >= walls[1].plane.point[0] &&
      beam.hi[0] <= walls[3].plane.point[0])
  )
    return;
  // Cut below the continuous beam. The lower shelf carries its weight
  // when the two outboard supports disappear together.
  const bounds: ISectionCutBounds = {
    lo,
    hi: [hi[0], hi[1], shoulder + width / 8],
  };
  const check = createSectionGeometryCheck(body);
  const next = cuts.map((c) =>
    walls.includes(c)
      ? retryOpenCut(
          { ...c, bounds, clipBounds: true },
          height / 100,
          upper,
          cuts,
          check,
        )
      : c,
  );
  const omitted = [S.LEFT_TORSO, S.RIGHT_TORSO].flatMap((s) =>
    sectionSubtree(s, configuration),
  );
  const revised = next.filter((c) => omitted.includes(c.section));
  if (
    revised.some(
      (c) => check(c).length || !closedCascade(body, next, c, configuration),
    )
  )
    return;
  const after = segmentBodySurfaces(body, omitted, next).surfaces;
  if (countOpenSeams(body, after, revised)) return;
  const rest = stripMesh(after, G.Upper);
  const high = rest.shells.filter((s) => s.hi[2] > ceiling);
  if (
    high.length !== 1 ||
    high[0].hi[2] !== hi[2] ||
    high[0].lo[0] > beam.lo[0] ||
    high[0].hi[0] < beam.hi[0] ||
    !high[0].triangles.some((f) => rest.materialByTriangle[f] === M.Eye)
  )
    return;
  return next;
}
