/**
 * A bent elbow can brush the hip while the fingers curl inside the
 * shoulder wall. A clean cap on that wall can still leave floating fingers.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { crosses } from '../mounts/checks';
import { armNeighbors } from './armLinks';
import { selectsExactly } from './cutsShell';
import { matchesWaistRims } from './moveShells';
import { envelope, touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { attached, fragmentTree } from './verifyFragments';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

/** Allow a brushing elbow only when the other contact is an actual hip
 * cap, joined edge for edge to the leg underneath. Any leg the elbow
 * touches must also touch that cap independently of the arm. */
function hipContact(body: Body, mesh: IStripMesh, links: Shell[], hip: Shell) {
  const lower = stripMesh(body, G.Lower);
  const waist = groupBounds(body, G.Lower).hi[2];
  if (!matchesWaistRims(mesh, new Set([hip.id]), lower, waist)) return false;
  const elbow = fragmentTree(mesh, links);
  const cap = fragmentTree(mesh, [hip]);
  return lower.shells.every((s) => {
    const part = fragmentTree(lower, [s]);
    return !crosses(elbow, part) || crosses(cap, part);
  });
}

export function inwardFist(
  body: Body,
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
): ISectionCut[] | undefined {
  const sign = arm.plane.normal[0];
  const wall = sign * torso.plane.point[0];
  const shoulder = sign * arm.plane.point[0];
  const elbow = forearm.plane.point[2],
    wrist = hand.plane.point[2];
  if (
    arm.mode !== Mode.REMOVE_SHELLS ||
    arm.bounds ||
    Math.abs(sign) !== 1 ||
    torso.plane.normal[0] !== sign ||
    torso.mode !== Mode.CLIP_AND_CAP ||
    wall <= 0 ||
    shoulder <= wall ||
    [torso, arm, forearm, hand].some((c) => c.group !== G.Upper) ||
    [forearm, hand].some(
      (c) =>
        !c.clipBounds ||
        !c.bounds ||
        c.mode !== Mode.CLIP_AND_CAP ||
        c.plane.normal[2] !== -1,
    ) ||
    wrist >= elbow ||
    (sign < 0 ? forearm.bounds?.hi : forearm.bounds?.lo)?.[0] !==
      arm.plane.point[0]
  )
    return;
  const mesh = stripMesh(body, G.Upper);
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const limb = mesh.shells.filter((s) => inner(s) > (wall + shoulder) / 2);
  // Metal paint alone is ambiguous. Require fingers on both sides of
  // the wall, all attached through the same mixed-material palm.
  const fingers = limb.filter((s) =>
    s.triangles.every((t) => mesh.materialByTriangle[t] === M.Weapon),
  );
  if (
    !fingers.some((s) => outer(s) < shoulder) ||
    !fingers.some((s) => inner(s) > shoulder) ||
    limb.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  const contacts = new StripSupports(mesh);
  const adjacent = (parts: Shell[]) => armNeighbors(mesh, contacts, parts);
  const palms = adjacent(fingers);
  const palm = palms[0];
  if (
    palms.length !== 1 ||
    !limb.includes(palm) ||
    inner(palm) >= shoulder ||
    outer(palm) <= shoulder ||
    palm.lo[1] <= 0 ||
    palm.lo[2] >= wrist ||
    palm.hi[2] <= wrist ||
    !palm.triangles.some((t) => mesh.materialByTriangle[t] === M.Weapon) ||
    fingers.some((s) => s.lo[1] <= palm.lo[1])
  )
    return;
  const fist = [...fingers, palm];
  const links = limb.filter(
    (s) => !fist.includes(s) && (s.lo[2] + s.hi[2]) / 2 < elbow,
  );
  const reach = [...fist, ...links];
  const upper = limb.filter((s) => !reach.includes(s));
  const cuff = adjacent(fist);
  if (
    [fist, links, upper].some(
      (parts) =>
        !parts.length ||
        touchingShells(mesh, parts, parts[0]).size !== parts.length,
    ) ||
    attached(fragmentTree(mesh, fist), G.Lower, body) ||
    attached(fragmentTree(mesh, upper), G.Lower, body) ||
    !cuff.length ||
    cuff.some((s) => !links.includes(s))
  )
    return;
  const roots = adjacent(reach);
  const hip = roots.find((s) => !upper.includes(s));
  const sockets = adjacent(limb);
  if (
    roots.length !== 2 ||
    !hip ||
    inner(hip) <= 0 ||
    !roots.some((s) => upper.includes(s)) ||
    sockets.length !== 2 ||
    !sockets.some((s) => inner(s) < 0 && outer(s) > 0) ||
    !hipContact(body, mesh, links, hip)
  )
    return;

  const group = G.Upper,
    mode = Mode.REMOVE_SHELLS;
  const bounds = envelope(limb);
  const x = sign < 0 ? bounds.hi[0] : bounds.lo[0];
  const lower = envelope(reach);
  // The actuator overlaps the palm. Put the wrist at the rear edge of
  // the fingers, then prove that the actuator stays with the forearm.
  const y = Math.min(...fingers.map((s) => s.lo[1]));
  const proposed: ISectionCut[] = [
    {
      group,
      mode,
      section: arm.section,
      bounds,
      plane: { point: [x, 0, 0], normal: arm.plane.normal },
    },
    {
      group,
      mode,
      section: forearm.section,
      bounds: lower,
      plane: { point: [0, 0, lower.hi[2]], normal: forearm.plane.normal },
    },
    {
      group,
      mode,
      section: hand.section,
      bounds: envelope(fist),
      plane: { point: [0, y, 0], normal: [0, 1, 0] },
    },
  ];
  const check = createSectionGeometryCheck(body);
  if (
    proposed.some(
      (c, i) =>
        !selectsExactly(body, mesh, c, [limb, reach, fist][i]) ||
        check(c).length,
    ) ||
    check(torso).length ||
    !closedCascade(body, [torso, ...proposed], torso)
  )
    return;
  return proposed;
}
