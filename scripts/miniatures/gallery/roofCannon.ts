/**
 * Keep a single offset center gun's bearing and the articulated hip
 * fairings out of side damage on bodies with shoulder stubs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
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
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { legContacts } from './cutsLegSeams';
import { envelope } from './repairArm';
import { backs } from './stripCandidates';
import { galleryEyes, stripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

const flanks = [
  [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
  [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
] as const;

export function protectRoofCannon(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  gun: IRemoval,
  configuration: C,
  stock: readonly IMiniatureMount[],
  head: ISectionCut,
): readonly ISectionCut[] {
  const { axis } = gun;
  if (
    configuration !== C.BIPED ||
    !axis ||
    gun.kind !== 'shell' ||
    gun.rear ||
    gun.location !== L.CENTER_TORSO ||
    !head.bounds ||
    head.plane.normal[1] !== 1 ||
    axis.frame.origin[1] >= head.plane.point[1] ||
    gun.center[2] - gun.height / 2 <= head.bounds.hi[2]
  )
    return cuts;
  const weapons = stock.filter((m) => weaponModuleStyle(m));
  if (
    weapons.length !== 1 ||
    weapons[0].location !== L.CENTER_TORSO ||
    weapons[0].isRearMounted !== false
  )
    return cuts;
  const isFlank = (cut: ISectionCut) => cut.group === G.Upper && cut !== head;
  const sides = cuts.filter(isFlank);
  if (sides.length !== 4) return cuts;
  const box = groupBounds(body, G.Upper);
  const { eye, headGroup } = galleryEyes(body, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return cuts;
  const mesh = stripMesh(body, G.Upper);
  const above = head.bounds.hi[2];
  const assembly = mesh.shells.filter((s) => s.lo[2] > above);
  const socket = assembly.find((s) => backs(mesh, s, gun));
  if (
    !socket ||
    assembly.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return cuts;
  const { component } = legContacts(mesh);
  if (
    component(socket, assembly).length !== assembly.length ||
    component(socket, mesh.shells).length !== mesh.shells.length
  )
    return cuts;
  const roof = envelope(assembly);
  if (roof.lo[0] >= 0 || roof.hi[0] <= 0 || roof.hi[2] !== box.hi[2])
    return cuts;
  // The upper group also carries the tops of the legs. Protect their
  // complete shells so a custom arm plug cannot settle on a hip instead.
  const hips = mesh.shells.filter((s) => s.lo[2] === box.lo[2]);
  const margin = Math.min(axis.width, axis.height) / 20;
  const floor = Math.max(...hips.map((s) => s.hi[2])) + margin;
  const ceiling = roof.lo[2] - margin;
  if (floor >= eye.lo[2] || ceiling <= above) return cuts;
  const bounds = {
    lo: [box.lo[0], box.lo[1], floor] as const,
    hi: [box.hi[0], box.hi[1], ceiling] as const,
  };
  let overhang = false;
  for (const [torso, arm, sign] of flanks) {
    const wall = sides.find((c) => c.section === torso),
      shoulder = sides.find((c) => c.section === arm);
    if (!wall || !shoulder) return cuts;
    for (const c of [wall, shoulder]) {
      const prior = c.bounds;
      if (
        c.mode !== Mode.CLIP_AND_CAP ||
        c.plane.normal[0] !== sign ||
        (prior &&
          (!c.clipBounds ||
            prior.lo.some(
              (n, i) => n !== box.lo[i] || prior.hi[i] !== box.hi[i],
            )))
      )
        return cuts;
    }
    const edge = shoulder.plane.point[0];
    if (
      sign * wall.plane.point[0] <= 0 ||
      sign * edge <= sign * wall.plane.point[0]
    )
      return cuts;
    if (roof.lo[0] < edge && roof.hi[0] > edge) overhang = true;
    if (
      !hips.some((s) => s.lo[0] < edge && s.hi[0] > edge) ||
      !mesh.shells.some(
        (s) =>
          s.lo[2] > floor &&
          s.hi[2] < ceiling &&
          s.lo[0] < edge &&
          s.hi[0] > edge,
      )
    )
      return cuts;
  }
  if (!overhang) return cuts;
  const check = createSectionGeometryCheck(body);
  const result = cuts.map((c) =>
    isFlank(c) ? { ...c, clipBounds: true, bounds } : c,
  );
  for (const c of result.filter(isFlank)) {
    if (check(c).length) return cuts;
    const omitted = sectionSubtree(c.section, configuration);
    const selected = result.filter((k) => omitted.includes(k.section));
    const after = segmentBodySurfaces(body, omitted, selected).surfaces;
    if (selected.length > 1 && countOpenSeams(body, after, selected))
      return cuts;
    const retained = stripMesh(after, G.Upper);
    const glass = retained.shells.find((s) =>
      s.triangles.some((t) => retained.materialByTriangle[t] === M.Eye),
    );
    if (
      !glass ||
      legContacts(retained).component(glass, retained.shells).length !==
        retained.shells.length
    )
      return cuts;
  }
  return result;
}
