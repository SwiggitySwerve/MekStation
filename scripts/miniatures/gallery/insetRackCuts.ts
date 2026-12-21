/**
 * Keep the backing of an inset launcher with its declared damage section.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ILauncherOutline } from './launcherOutline';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IRemoval } from './types';

import { galleryCutPlan } from './cuts';
import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { backs } from './stripCandidates';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

/** A centered launcher above a projecting cockpit can sit behind the
 * original nose cut. Tilt that plane about its neck. Leave a bearing behind
 * the upper row without taking either flank or moving the visor cut down. */
function roofCut(
  cuts: readonly ISectionCut[],
  root: IRemoval,
  upper: ILauncherOutline,
): ISectionCut | undefined {
  const head = cuts.find((c) => c.section === S.HEAD);
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.group !== G.Upper ||
    head.mode !== Mode.CLIP_AND_CAP ||
    head.plane.normal[1] !== 1
  )
    return;
  const { point } = head.plane;
  const [x, y, z] = root.center;
  const { lo, hi } = head.bounds;
  if (z <= hi[2] || y >= point[1] || point[2] >= z) return;
  const left = cuts.find((c) => c.section === S.LEFT_TORSO);
  const right = cuts.find((c) => c.section === S.RIGHT_TORSO);
  const radius = upper.width / 2 + upper.height * 0.75;
  if (
    !left ||
    !right ||
    left.plane.normal[0] !== -1 ||
    right.plane.normal[0] !== 1 ||
    x - radius <= left.plane.point[0] ||
    x + radius >= right.plane.point[0] ||
    x - radius > lo[0] ||
    x + radius < hi[0]
  )
    return;
  const top = Math.max(
    ...upper.outline.map(([u, v]) => applyFrame(upper.frame, [u, 0, v])[2]),
  );
  const slope = (point[1] - y + upper.height / 2) / (z - point[2]);
  const length = Math.hypot(1, slope);
  return {
    ...head,
    plane: { point, normal: [0, 1 / length, slope / length] },
    bounds: { lo: [x - radius, lo[1], lo[2]], hi: [x + radius, hi[1], top] },
  };
}

/** A drum beside an offset cockpit can lie entirely inside the generic
 * flank. Select the independent carrier, its rear collar and attached
 * details together. Never remove their shared hull or any visor faces. */
export function insetRackPlan(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  mesh: IStripMesh,
  root: IRemoval,
  upper?: ILauncherOutline,
): ReturnType<typeof galleryCutPlan> | undefined {
  const plan = galleryCutPlan(surfaces, geometry);
  const check = createSectionGeometryCheck(surfaces);
  if (upper) {
    const roof = roofCut(plan.refined, root, upper);
    if (!roof || check(roof).length) return;
    return {
      ...plan,
      refined: plan.refined.map((c) => (c.section === S.HEAD ? roof : c)),
    };
  }
  const left = root.location === L.LEFT_TORSO;
  const section = left ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const sign = left ? -1 : 1;
  const side = plan.refined.find((c) => c.section === section);
  if (
    !side ||
    side.plane.normal[0] !== sign ||
    sign * root.center[0] + root.width / 2 >= sign * side.plane.point[0]
  )
    return;
  const carrier = mesh.shells.find((s) => backs(mesh, s, root));
  if (!carrier) return;
  const contacts = new ShellContacts(mesh);
  const adjacent = contacts.neighbors(carrier.id).map((id) => mesh.shells[id]);
  const trunks = adjacent.filter((s) => s.lo[2] < carrier.lo[2]);
  const [trunk] = trunks;
  if (
    trunks.length !== 1 ||
    trunk.lo[0] >= 0 ||
    trunk.hi[0] <= 0 ||
    trunk.hi[2] >= carrier.hi[2]
  )
    return;
  const parts = [carrier, ...adjacent.filter((s) => s !== trunk)];
  if (
    parts.some(
      (s) =>
        s.triangles.some((t) => mesh.protectedFaces.has(t)) ||
        sign * (s.lo[0] + s.hi[0]) <= 0 ||
        s.hi[2] > carrier.hi[2] ||
        contacts
          .neighbors(s.id)
          .some((id) => id !== trunk.id && !parts.includes(mesh.shells[id])),
    )
  )
    return;
  const bounds = envelope(parts);
  const cut: ISectionCut = {
    group: G.Upper,
    section,
    mode: Mode.REMOVE_SHELLS,
    bounds,
    plane: { point: [0, 0, bounds.lo[2]], normal: [0, 0, 1] },
  };
  const refined = [...plan.refined, cut];
  if (
    !selectsExactly(surfaces, mesh, cut, parts) ||
    check(cut).length ||
    !closedCascade(surfaces, refined, side, geometry.configuration)
  )
    return;
  return { ...plan, refined };
}
