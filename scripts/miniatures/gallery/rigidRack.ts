/**
 * A filled missile cartridge can become a separate shell once its floor
 * stops sharing vertices with the hull. Keep the leg-bearing hip intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { protectRigidHip } from './cutsRigidHip';
import { selectsExactly } from './cutsShell';
import { backs, frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function registerRigidRack(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration?: C,
): readonly ISectionCut[] {
  if (configuration !== C.BIPED || body.some((s) => s.group === G.Upper))
    return cuts;
  const racks = paired.filter(
    (r) =>
      r.kind === 'wells' &&
      !r.rear &&
      r.openings === 5 &&
      r.face?.wells?.length === 5,
  );
  const [rack] = racks;
  if (
    racks.length !== 1 ||
    !rack.face ||
    !rack.reach ||
    (rack.location !== L.LEFT_TORSO && rack.location !== L.RIGHT_TORSO) ||
    paired.some((r) => r !== rack && r.location === rack.location)
  )
    return cuts;
  const sign = rack.location === L.LEFT_TORSO ? -1 : 1;
  const section = sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const mesh = stripMesh(body, G.Lower);
  const [x, , z] = rack.center;
  const id = frontFace(mesh, undefined, x, z, 1).shell;
  if (id === undefined) return cuts;
  const sleeve = mesh.shells[id];
  const { lo, hi } = sleeve;
  const edge = sign < 0 ? hi[0] : lo[0];
  const size = rack.face.width;
  if (
    sign * edge <= 0 ||
    lo[1] <= 0 ||
    !backs(mesh, sleeve, rack) ||
    sleeve.triangles.some((f) => mesh.protectedFaces.has(f)) ||
    Math.abs(hi[0] - lo[0] - size) > size * 0.05 ||
    Math.abs(hi[2] - lo[2] - rack.face.height) > size * 0.05 ||
    Math.abs(hi[1] - rack.center[1]) > size * 0.01
  )
    return cuts;
  const support = new ShellContacts(mesh).neighbors(id);
  if (
    support.length !== 1 ||
    !mesh.shells[support[0]].triangles.some(
      (t) => mesh.materialByTriangle[t] === M.Eye,
    )
  )
    return cuts;
  const insert: ISectionCut = {
    section,
    group: G.Lower,
    mode: Mode.REMOVE_SHELLS,
    plane: { normal: [sign, 0, 0], point: [edge, 0, 0] },
    bounds: { lo, hi },
  };
  if (!selectsExactly(body, mesh, insert, [sleeve])) return cuts;
  const stripped = segmentBodySurfaces(body, [section], [insert]);
  if (stripped.removedTriangles !== sleeve.triangles.length) return cuts;
  const frame = protectRigidHip(stripped.surfaces, cuts);
  if (frame === cuts) return cuts;
  const result = [...frame, insert];
  const check = createSectionGeometryCheck(body);
  for (const cut of result) {
    if (cuts.includes(cut)) continue;
    if (check(cut).length) return cuts;
    if (
      (cut.section === S.LEFT_TORSO || cut.section === S.RIGHT_TORSO) &&
      cut !== insert &&
      !closedCascade(body, result, cut, configuration)
    )
      return cuts;
  }
  return result;
}
