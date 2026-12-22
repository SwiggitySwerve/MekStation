/**
 * A bent arm can carry the fist across the shoulder plane and the elbow
 * back under the shoulder armor. Follow the artist's actual joints.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';
import type { IFragment } from './verifyFragments';

import { armNeighbors, supportedShoulder } from './armLinks';
import { angledPlane } from './cutsReach';
import { selectsExactly } from './cutsShell';
import { moveShells, sameSelection } from './moveShells';
import {
  envelope,
  movedShells,
  supportedHand,
  touchingShells,
} from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

export function forwardShellCut(
  section: ISectionCut['section'],
  parts: readonly Shell[],
): ISectionCut {
  const bounds = envelope(parts);
  return {
    section,
    mode: Mode.REMOVE_SHELLS,
    group: G.Upper,
    bounds,
    plane: { point: [0, bounds.lo[1], 0], normal: [0, 1, 0] },
  };
}

/** The elbow and forearm can overlap in depth or in height. Try the middle
 * of each overlap and require an exact shell-for-shell match at runtime. */
function elbowCut(
  body: Body,
  mesh: IStripMesh,
  forearm: ISectionCut,
  parts: Shell[],
  parents: Shell[],
) {
  const cut = forwardShellCut(forearm.section, parts);
  const { lo, hi } = cut.bounds!;
  const upper = envelope(parents);
  const depth = (upper.hi[1] + lo[1]) / 2;
  const height = (upper.lo[2] + hi[2]) / 2;
  const candidates: ISectionCut[] = [
    cut,
    { ...cut, plane: { point: [0, depth, 0], normal: cut.plane.normal } },
    { ...cut, bounds: { lo, hi: [hi[0], hi[1], height] } },
  ];
  return candidates.find((candidate) =>
    selectsExactly(body, mesh, candidate, parts),
  );
}

export function repairReachingHand(
  body: Body,
  cuts: readonly ISectionCut[],
  configuration: C,
  fragment: IFragment,
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
): IFragmentRepair | undefined {
  const {
    shells,
    tree: { box },
  } = fragment;
  const elbow = forearm.plane.point[1],
    wrist = hand.plane.point[1];
  const sleeve = shells.length === 1;
  if (
    configuration !== C.BIPED ||
    [hand, forearm].some(
      (c) =>
        c.mode !== Mode.CLIP_AND_CAP ||
        !c.bounds ||
        !c.clipBounds ||
        c.plane.normal[1] !== 1,
    ) ||
    box.min.y <= Math.max(0, elbow) ||
    (sleeve ? box.max.y >= wrist : box.max.y <= wrist)
  )
    return;
  const transfer = moveShells(
    body,
    G.Lower,
    shells,
    sleeve ? 'sleeve-rim' : 'mixed-arm',
  );
  if (!transfer) return;
  const { surfaces, original, moved, triangles } = transfer;
  for (const cut of cuts) {
    if ([arm, torso, forearm, hand].includes(cut)) continue;
    if (cut.group === G.Upper && cut.mode === Mode.REMOVE_SHELLS) {
      if (!sameSelection(body, surfaces, moved, cut, false)) return;
    } else {
      const sample = cut.group === G.Lower ? original : moved;
      if (segmentBodySurfaces(sample, [cut.section], [cut]).removedTriangles)
        return;
    }
  }

  const mesh = stripMesh(surfaces, G.Upper);
  const contacts = new StripSupports(mesh);
  const sign = torso.plane.normal[0];
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const wall = sign * torso.plane.point[0];
  const side = mesh.shells.filter((s) => inner(s) > wall);

  // A wrist patch marks the palm. A smaller enclosed plate marks the
  // sleeve instead, so the wrist must separate it from the fingers.
  const tips = movedShells(mesh, triangles);
  const front = touchingShells(
    mesh,
    side.filter((s) => s.lo[1] > elbow),
    tips[0],
  );
  if (front.size <= tips.length || !tips.every((s) => front.has(s))) return;
  const fist = [...front].filter(
    (s) => !sleeve || (s.lo[1] + s.hi[1]) / 2 > wrist,
  );
  if (!fist.length) return;
  const palm = envelope(fist);
  if (
    palm.hi[1] <= wrist ||
    (sign < 0 ? -palm.lo[0] : palm.hi[0]) < sign * arm.plane.point[0]
  )
    return;

  let links: Shell[];
  if (sleeve) {
    links = [...front].filter((s) => !fist.includes(s));
    if (!tips.every((s) => links.includes(s))) return;
  } else {
    // Follow the one cuff and any side-mounted housing back from the
    // wrist. The shoulder rises above this band by more than a palm.
    const cuffs = armNeighbors(mesh, contacts, fist);
    if (cuffs.length !== 1) return;
    const top = palm.hi[2];
    const candidates = side.filter(
      (s) =>
        !front.has(s) && s.lo[2] < top && s.hi[2] < top + (top - palm.lo[2]),
    );
    links = [...touchingShells(mesh, candidates, cuffs[0])];
  }
  if (!supportedHand(mesh, fist, links, surfaces, sleeve ? 0 : triangles))
    return;
  const reach = [...fist, ...links];
  const joint = supportedShoulder(surfaces, mesh, contacts, side, reach);
  if (!joint || joint.limb.length !== side.length) return;
  const sockets = joint.sockets.filter((s) => inner(s) > 0);
  if (sockets.length !== 1 || outer(sockets[0]) <= wall) return;
  const shoulder = (sign * (wall + outer(sockets[0]))) / 2;
  const whole: ISectionCut = {
    section: arm.section,
    mode: Mode.REMOVE_SHELLS,
    group: G.Upper,
    bounds: envelope(side),
    plane: angledPlane(
      { ...arm, plane: { point: [shoulder, 0, 0], normal: arm.plane.normal } },
      Math.min(...side.map(inner)),
      palm.hi[1],
    ),
  };
  const distal = forwardShellCut(hand.section, fist);
  const lower = elbowCut(surfaces, mesh, forearm, reach, joint.parents);
  const check = createSectionGeometryCheck(surfaces);
  if (
    !lower ||
    !selectsExactly(surfaces, mesh, distal, fist) ||
    !selectsExactly(surfaces, mesh, whole, side) ||
    [distal, lower, whole, torso].some((c) => check(c).length)
  )
    return;
  const revised = cuts.map((c) =>
    c === arm ? whole : c === forearm ? lower : c === hand ? distal : c,
  );
  if (!closedCascade(surfaces, revised, torso, configuration)) return;
  return {
    surfaces,
    cuts: revised,
    repairs: [
      { section: sleeve ? forearm.section : hand.section, shells, triangles },
    ],
  };
}
