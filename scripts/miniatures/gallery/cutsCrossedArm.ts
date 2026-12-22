/**
 * Follow an open, forward arm cut when the artist posed the knuckles
 * across the centerline. Never trim the fist against the side of the hull.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { angledPlane } from './cutsReach';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { envelope, supportedHand } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { attached, fragmentTree } from './verifyFragments';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

export function retryCrossedArm(
  body: readonly IMiniatureSurface[],
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
): ISectionCut[] | undefined {
  const sign = arm.plane.normal[0];
  const wall = sign * torso.plane.point[0];
  const shoulder = sign * arm.plane.point[0];
  const elbow = forearm.plane.point[1];
  const wrist = hand.plane.point[1];
  if (
    [torso, arm, forearm, hand].some(
      (c) => c.group !== G.Upper || c.mode !== Mode.CLIP_AND_CAP,
    ) ||
    arm.bounds ||
    Math.abs(sign) !== 1 ||
    torso.plane.normal[0] !== sign ||
    wall <= 0 ||
    shoulder <= wall ||
    elbow <= 0 ||
    wrist <= elbow ||
    [forearm, hand].some((c) => !c.clipBounds || c.plane.normal[1] !== 1)
  )
    return;
  const check = createSectionGeometryCheck(body);
  if (
    !openSeamOnly(arm, check) ||
    !openSeamOnly(forearm, check) ||
    check(hand).length ||
    (check(torso).length && !openSeamOnly(torso, check))
  )
    return;

  const mesh = stripMesh(body, G.Upper);
  const { shells } = mesh;
  const limit = torso.bounds;
  if (
    limit &&
    shells.some((s) => !inBounds(...s.lo, limit) || !inBounds(...s.hi, limit))
  )
    return;
  const visor = shells.filter((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  const knuckle = wrist + (wrist - elbow) / 2;
  const tips = shells.filter(
    (s) => s.lo[1] > knuckle && s.lo[0] <= 0 && s.hi[0] >= 0,
  );
  if (!tips.length || visor.length !== 1 || visor[0].hi[1] >= elbow) return;
  const contacts = new ShellContacts(mesh);
  const adjacent = (s: Shell) => contacts.neighbors(s.id).map((i) => shells[i]);
  const follow = (start: Shell, accept: (s: Shell) => boolean) => {
    const found = new Set([start]);
    for (const s of found)
      for (const n of adjacent(s)) if (accept(n)) found.add(n);
    return [...found];
  };
  // Each joint follows the same fingertip back to its measured depth.
  // A nearby gun or breastplate can overlap the box without touching it.
  const forward = (depth: number) => follow(tips[0], (s) => s.lo[1] > depth);
  const fist = forward(knuckle);
  const reach = forward(elbow);
  const limb = forward(0);
  const links = reach.filter((s) => !fist.includes(s));
  const upper = limb.filter((s) => !reach.includes(s));
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const flank = shells.filter(
    (s) => !limb.includes(s) && inner(s) > 0 && outer(s) > wall,
  );
  const socket = new Set(
    limb.flatMap(adjacent).filter((s) => !limb.includes(s)),
  );
  const side = [...flank, ...limb];
  // Helmet paint can also appear on a raised knuckle. Only the reach
  // entirely ahead of the visor may contain it. Preserve the whole eye
  // shell, every glint and any hand resting on the opposite motion group.
  if (
    tips.some((s) => !fist.includes(s)) ||
    !upper.some((s) => inner(s) > wall && outer(s) > shoulder) ||
    socket.size !== 1 ||
    !flank.some((s) => socket.has(s)) ||
    reach.some((s) => adjacent(s).some((n) => !limb.includes(n))) ||
    side.some((s) =>
      s.triangles.some(
        (t) =>
          mesh.protectedFaces.has(t) &&
          (!reach.includes(s) || mesh.materialByTriangle[t] !== M.Helmet),
      ),
    ) ||
    !supportedHand(mesh, fist, links, body, 0) ||
    attached(fragmentTree(mesh, [...upper, ...flank]), G.Lower, body)
  )
    return;

  const mode = Mode.REMOVE_SHELLS;
  const group = G.Upper;
  // Offset both walls together by one fifth of the shoulder gap to
  // exclude the socket from the arm and keep the full torso clearance.
  const slope = (cut: ISectionCut, depth: number) => {
    const x = cut.plane.point[0] + (sign * (shoulder - wall)) / 5;
    const plane = { point: [x, 0, 0] as const, normal: cut.plane.normal };
    return angledPlane({ ...cut, plane }, 0, depth);
  };
  const palm = envelope(fist);
  const proposed: ISectionCut[] = [
    { group, mode, section: torso.section, plane: slope(torso, palm.lo[1]) },
    {
      group,
      mode,
      section: arm.section,
      plane: slope(arm, wrist),
      bounds: envelope(limb),
    },
    {
      group,
      mode,
      section: forearm.section,
      plane: forearm.plane,
      bounds: envelope(reach),
    },
    { group, mode, section: hand.section, plane: hand.plane, bounds: palm },
  ];
  for (const [i, removed] of [side, limb, reach, fist].entries()) {
    const cut = proposed[i];
    const retained = follow(visor[0], (s) => !removed.includes(s));
    if (
      retained.length + removed.length !== shells.length ||
      !selectsExactly(body, mesh, cut, removed) ||
      check(cut).length ||
      !closedCascade(body, proposed, cut)
    )
      return;
  }
  return proposed;
}
