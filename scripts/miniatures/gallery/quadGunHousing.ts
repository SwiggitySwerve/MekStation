/**
 * A rigid quad can carry twin bores on one side and a single lined bore
 * on the other. Their casings overlap the tops of the front hip joints.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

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

import type { IRemoval } from './types';

import { selectsExactly } from './cutsShell';
import { backs } from './stripCandidates';
import { stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** The mounting face alone identifies only the liner. Find the entire
 * casting by reflecting the opposite one, allowing for simplification. */
function mirror(left: Shell, right: Shell, tolerance: number) {
  return (
    left.hi[0] < 0 &&
    right.lo[0] > 0 &&
    [
      left.lo[0] + right.hi[0],
      left.hi[0] + right.lo[0],
      left.lo[1] - right.lo[1],
      left.hi[1] - right.hi[1],
      left.lo[2] - right.lo[2],
      left.hi[2] - right.hi[2],
    ].every((d) => Math.abs(d) < tolerance)
  );
}

export function registerQuadGunHousings(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] {
  if (
    paired.length !== 3 ||
    paired.some(
      (p) =>
        p.rear ||
        p.kind !== 'shell' ||
        !p.axis ||
        p.openings ||
        p.axis.frame.forward[1] < 0.99,
    )
  )
    return cuts;
  const twin = paired.filter((p) => p.location === L.LEFT_TORSO);
  const single = paired.find((p) => p.location === L.RIGHT_TORSO);
  if (
    twin.length !== 2 ||
    !single ||
    Math.abs(twin[0].center[2] - twin[1].center[2]) <
      Math.min(twin[0].height, twin[1].height)
  )
    return cuts;
  const mesh = stripMesh(body, G.Lower),
    { shells } = mesh;
  const hulls = shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  const [core] = hulls;
  if (hulls.length !== 1 || core.lo[0] >= 0 || core.hi[0] <= 0) return cuts;
  const left = shells.find((s) => twin.every((p) => backs(mesh, s, p)));
  const liner = shells.find((s) => backs(mesh, s, single));
  if (!left || !liner) return cuts;
  const links = new ShellContacts(mesh);
  const adjacent = (s: Shell) => links.neighbors(s.id).map((i) => shells[i]);
  const supports = adjacent(liner);
  const right = supports.find((s) => s !== core);
  if (
    supports.length !== 2 ||
    !supports.includes(core) ||
    !right ||
    !mirror(left, right, single.width * 0.05) ||
    liner.lo.some((v, i) => v < right.lo[i] || liner.hi[i] > right.hi[i])
  )
    return cuts;
  const revised = cuts.slice();
  const check = createSectionGeometryCheck(body);
  for (const [section, thigh, sign, casting, parts] of [
    [S.LEFT_TORSO, S.FRONT_LEFT_THIGH, -1, left, [left]],
    [S.RIGHT_TORSO, S.FRONT_RIGHT_THIGH, 1, right, [right, liner]],
  ] as const) {
    const match = cuts.filter((c) => c.section === section),
      [side] = match;
    const leg = cuts.find((c) => c.section === thigh);
    if (
      match.length !== 1 ||
      !side.clipBounds ||
      !side.bounds ||
      side.mode !== Mode.CLIP_AND_CAP ||
      side.plane.normal[0] !== sign ||
      !leg ||
      leg.plane.normal[2] !== -1 ||
      parts.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
    )
      return cuts;
    // The hip must join the central hull directly, independently of the
    // housing. Never remove a casing carrying any other attached detail.
    const attached = adjacent(casting).filter((s) => s !== liner);
    const hip = attached.find((s) => s !== core);
    const floor = side.bounds.lo[2],
      joint = leg.plane.point[2];
    if (
      attached.length !== 2 ||
      !attached.includes(core) ||
      !hip ||
      !adjacent(hip).includes(core) ||
      hip.lo[2] >= joint ||
      hip.hi[2] >= floor ||
      casting.lo[2] <= joint ||
      casting.lo[2] >= floor ||
      casting.hi[2] <= floor
    )
      return cuts;
    const cut: ISectionCut = {
      section,
      group: G.Lower,
      mode: Mode.REMOVE_SHELLS,
      plane: side.plane,
      bounds: side.bounds,
    };
    if (!selectsExactly(body, mesh, cut, parts) || check(cut).length)
      return cuts;
    revised[cuts.indexOf(side)] = cut;
  }
  return revised;
}
