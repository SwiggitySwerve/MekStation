/**
 * On a low biped the hips can be outboard of the arms. A lateral torso
 * cut then takes the only bridge from a grounded leg back to the hull.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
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
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { crosses } from '../mounts/checks';
import { protectRigidHip } from './cutsRigidHip';
import { galleryEyes, stripMesh, type IStripMesh } from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { attached } from './verifyFragments';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];

const sides = [
  [S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND, S.LEFT_THIGH],
  [
    S.RIGHT_TORSO,
    S.RIGHT_UPPER_ARM,
    S.RIGHT_FOREARM,
    S.RIGHT_HAND,
    S.RIGHT_THIGH,
  ],
] as const;

/** Follow the complete leg from below the thigh cut to the repaired
 * hip cap. Only the rear half of this pose may carry the upper joint. */
function rearLeg(
  mesh: IStripMesh,
  thigh: ISectionCut,
  wall: number,
  sign: number,
) {
  if (
    thigh.group !== G.Lower ||
    thigh.mode !== Mode.REMOVE_SHELLS ||
    !thigh.bounds ||
    thigh.plane.normal[2] !== -1
  )
    return;
  const z = thigh.plane.point[2],
    waist = thigh.bounds.hi[2];
  const legs = mesh.shells.filter(
    (s) =>
      s.lo[2] < z &&
      s.hi[2] > waist &&
      sign * (sign < 0 ? s.hi[0] : s.lo[0]) > sign * wall,
  );
  if (legs.length !== 1) return;
  const [leg] = legs;
  for (const t of leg.triangles)
    for (let k = 0; k < 3; k++) {
      const v = 3 * mesh.indices[t * 3 + k];
      if (mesh.positions[v + 2] >= z && mesh.positions[v + 1] >= 0) return;
    }
  return { tree: shellTree(mesh, leg.id), waist };
}

/** A loose island can still touch the leg. Require contact with a
 * continuous shell that spans the center of the surviving torso. */
function joined(tree: ReturnType<typeof shellTree>, body: Body) {
  const mesh = stripMesh(body, G.Upper);
  return mesh.shells.some(
    (s) => s.lo[0] < 0 && s.hi[0] > 0 && crosses(tree, shellTree(mesh, s.id)),
  );
}

export function protectHipSockets(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  configuration: C,
): readonly ISectionCut[] {
  if (configuration !== C.BIPED) return cuts;
  if (!body.some((s) => s.group === G.Upper))
    return protectRigidHip(body, cuts);
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper || eye.lo[0] >= 0 || eye.hi[0] <= 0)
    return cuts;
  const lower = stripMesh(body, G.Lower);
  const top = groupBounds(body, G.Upper);
  const shoulder = groupBounds(body, G.Lower).hi[2];
  const gap = eye.lo[2] - shoulder;
  if (gap <= 0 || top.hi[1] <= eye.hi[1] * 2) return cuts;
  const check = createSectionGeometryCheck(body);
  const changes = new Map<S, ISectionCut>();
  for (const [i, ids] of sides.entries()) {
    const sign = i ? 1 : -1;
    const row = ids.map((id) => cuts.filter((c) => c.section === id));
    if (row.some((matches) => matches.length !== 1)) return cuts;
    const [torso, arm, elbow, hand, thigh] = row.map((matches) => matches[0]);
    if (
      [torso, arm, elbow, hand].some(
        (c) => c.group !== G.Upper || c.mode !== Mode.CLIP_AND_CAP,
      ) ||
      torso.plane.normal[0] !== sign ||
      arm.plane.normal[0] !== sign ||
      elbow.plane.normal[1] !== 1 ||
      hand.plane.normal[1] !== 1
    )
      return cuts;
    const leg = rearLeg(lower, thigh, torso.plane.point[0], sign);
    if (!leg || top.lo[2] >= leg.waist || !joined(leg.tree, body)) return cuts;
    const omitted = sectionSubtree(torso.section, configuration);
    const before = segmentBodySurfaces(body, omitted, cuts);
    if (attached(leg.tree, G.Upper, before.surfaces)) return cuts;

    // Keep the lower third of the clearance above the hip. Below that
    // bridge, the arms hang ahead of the bearing and reach forward.
    const flank: ISectionCut = {
      ...torso,
      clipBounds: true,
      bounds: { lo: [top.lo[0], top.lo[1], shoulder + gap / 3], hi: top.hi },
    };
    const box: ISectionCutBounds = {
      lo: [sign < 0 ? top.lo[0] : eye.hi[0], 0, top.lo[2]],
      hi: [sign < 0 ? eye.lo[0] : top.hi[0], top.hi[1], top.hi[2]],
    };
    const down = (section: S, z: number): ISectionCut => ({
      ...arm,
      section,
      clipBounds: true,
      bounds: box,
      plane: { point: [0, 0, z], normal: [0, 0, -1] },
    });
    const limb = down(arm.section, shoulder);
    const forearm = [leg.waist, (leg.waist + shoulder) / 2]
      .map((z) => down(elbow.section, z))
      .find((c) => !check(c).length);
    if (!forearm) return cuts;
    const wrist: ISectionCut = {
      ...hand,
      clipBounds: true,
      bounds: {
        lo: box.lo,
        hi: [box.hi[0], box.hi[1], forearm.plane.point[2]],
      },
      plane: { point: [0, top.hi[1] / 2, 0], normal: [0, 1, 0] },
    };
    const proposed = [flank, limb, forearm, wrist];
    if (proposed.some((c) => check(c).length)) return cuts;
    const result = segmentBodySurfaces(body, omitted, proposed);
    if (
      countOpenSeams(body, result.surfaces, proposed) ||
      !joined(leg.tree, result.surfaces)
    )
      return cuts;
    for (const cut of proposed) changes.set(cut.section, cut);
  }
  return cuts.map((c) => changes.get(c.section) ?? c);
}
