/**
 * A rigid biped can have a wide common hip below a narrow cockpit. A
 * lateral arm plane through both will amputate the tops of its legs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { selectsExactly } from './cutsShell';
import { stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

/** Trace both grounded legs to the same bearing, then to the visor.
 * Detached print details do not constitute supports. */
function supports(mesh: IStripMesh, floor: number) {
  const legs = mesh.shells
    .filter((s) => s.lo[2] === floor)
    .sort((a, b) => a.lo[0] - b.lo[0]);
  if (legs.length !== 2 || legs[0].hi[0] >= 0 || legs[1].lo[0] <= 0) return;
  const links = new ShellContacts(mesh);
  const [left, right] = legs.map((leg) => links.neighbors(leg.id));
  if (left.length !== 1 || right.length !== 1 || left[0] !== right[0]) return;
  const hip = mesh.shells[left[0]];
  const above = links
    .neighbors(hip.id)
    .map((id) => mesh.shells[id])
    .filter((s) => !legs.includes(s));
  if (above.length !== 1 || legs.some((leg) => leg.hi[2] >= hip.hi[2])) return;
  const [hull] = above;
  if (!hull.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye)) return;
  const pods = links
    .neighbors(hull.id)
    .filter((id) => id !== hip.id)
    .map((id) => mesh.shells[id]);
  if (
    pods.some(
      (p) =>
        links.neighbors(p.id).length !== 1 ||
        p.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  return { legs, hip, pods };
}

export function protectRigidHip(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (
    cuts.some(
      (c) =>
        c.section === S.LEFT_FOREARM ||
        c.section === S.LEFT_HAND ||
        c.section === S.RIGHT_FOREARM ||
        c.section === S.RIGHT_HAND,
    )
  )
    return cuts;
  const floor = groupBounds(body, G.Lower).lo[2];
  const mesh = stripMesh(body, G.Lower);
  const base = supports(mesh, floor);
  if (!base || base.pods.length !== 2) return cuts;
  const { legs, hip, pods } = base;
  const check = createSectionGeometryCheck(body);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const [i, [side, upper]] of (
    [
      [S.LEFT_TORSO, S.LEFT_UPPER_ARM],
      [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM],
    ] as const
  ).entries()) {
    const sign = i ? 1 : -1;
    const row = cuts.filter((c) => c.section === side || c.section === upper);
    const torso = row.find((c) => c.section === side),
      arm = row.find((c) => c.section === upper);
    if (
      row.length !== 2 ||
      !torso?.bounds ||
      !arm?.bounds ||
      row.some(
        (c) =>
          c.group !== G.Lower ||
          c.mode !== Mode.CLIP_AND_CAP ||
          !c.clipBounds ||
          c.plane.normal[0] !== sign ||
          c.bounds!.lo[2] >= legs[i].hi[2],
      )
    )
      return cuts;
    const wall = sign * torso.plane.point[0],
      shoulder = sign * arm.plane.point[0];
    const pod = pods.find((p) => sign * (i ? p.lo[0] : p.hi[0]) > wall);
    if (
      !pod ||
      wall <= 0 ||
      shoulder <= wall ||
      sign * (pod.lo[0] + pod.hi[0]) <= 2 * shoulder ||
      pod.lo[2] <= legs[i].hi[2] ||
      pod.hi[2] <= hip.hi[2] ||
      sign * (i ? legs[i].hi[0] : legs[i].lo[0]) <= wall
    )
      return cuts;
    const limb: ISectionCut = {
      group: G.Lower,
      section: upper,
      plane: arm.plane,
      mode: Mode.REMOVE_SHELLS,
      bounds: { lo: pod.lo, hi: pod.hi },
    };
    const { lo, hi } = torso.bounds;
    const flank: ISectionCut = {
      ...torso,
      bounds: { lo: [lo[0], lo[1], hip.hi[2]], hi },
    };
    if (
      !selectsExactly(body, mesh, limb, [pod]) ||
      check(limb).length ||
      check(flank).length
    )
      return cuts;
    const pair = [flank, limb];
    const result = segmentBodySurfaces(
      body,
      sectionSubtree(side, C.BIPED),
      pair,
    );
    if (
      result.removedTriangles <= pod.triangles.length ||
      countOpenSeams(body, result.surfaces, pair)
    )
      return cuts;
    const remnant = stripMesh(result.surfaces, G.Lower);
    const support = supports(remnant, floor);
    if (
      remnant.shells.length !== mesh.shells.length - 1 ||
      support?.pods.length !== 1
    )
      return cuts;
    changes.set(torso, flank);
    changes.set(arm, limb);
  }
  return cuts.map((c) => changes.get(c) ?? c);
}
